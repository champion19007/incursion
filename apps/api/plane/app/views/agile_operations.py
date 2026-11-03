from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.views.agile import configuration, item_data, item_query, reorder_items, visible_items
from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db.models import AgileChange, AgileSnapshot, AgileWorkItem, Cycle, Issue, IssueActivity, Project, State


def totals(query, roles):
    result = {
        "total": 0,
        "completed": 0,
        "blocked": 0,
        "points": "0",
        "completed_points": "0",
        "unestimated": 0,
        "iocaine": 0,
    }
    points = Decimal(0)
    completed = Decimal(0)
    for issue in query.select_related("state").prefetch_related("agile_details"):
        metadata = next(iter(issue.agile_details.all()), None)
        result["iocaine"] += bool(metadata and metadata.is_iocaine)
        if metadata and metadata.kind in ("task", "epic") or not metadata and issue.parent_id:
            continue
        values = metadata.role_points if metadata else {}
        estimate = sum((Decimal(value) for value in values.values() if value is not None), Decimal(0))
        done = issue.state is not None and issue.state.group == "completed"
        result["total"] += 1
        result["completed"] += done
        result["blocked"] += bool(metadata and metadata.blocked_note)
        result["unestimated"] += any(values.get(role["id"]) is None for role in roles)
        points += estimate
        if done:
            completed += estimate
    result["points"], result["completed_points"] = str(points), str(completed)
    return result


def capture(project):
    day = timezone.localtime(timezone.now(), ZoneInfo(project.timezone)).date()
    roles = configuration(project).estimation_roles
    scopes = [("project", visible_items(project))]
    scopes.extend(
        (str(cycle.id), visible_items(project).filter(issue_cycle__cycle=cycle, issue_cycle__deleted_at__isnull=True))
        for cycle in Cycle.objects.filter(project=project, archived_at__isnull=True)
    )
    for scope, query in scopes:
        AgileSnapshot.objects.update_or_create(
            project=project,
            day=day,
            scope=scope,
            defaults={"totals": totals(query, roles)},
        )


class AgileMoveEndpoint(ProjectPlanningEndpoint):
    @transaction.atomic
    def post(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)

        class Move(serializers.Serializer):
            version = serializers.IntegerField(min_value=0)
            expected_state = serializers.UUIDField(allow_null=True)
            state_id = serializers.UUIDField(required=False)
            lane = serializers.CharField(max_length=40, allow_blank=True, required=False)
            archive = serializers.BooleanField(required=False)
            anchor_id = serializers.UUIDField(required=False)
            position = serializers.ChoiceField(choices=("before", "after"), default="before")

        data = Move(data=request.data)
        data.is_valid(raise_exception=True)
        data = data.validated_data
        if data.get("anchor_id"):
            from plane.app.permissions.agile_policy import project_capabilities

            if "plan_sprints" not in project_capabilities(project_id, request.user):
                raise PermissionDenied("Your project role does not permit reordering work.")
        Project.objects.select_for_update().get(pk=project_id)
        issue = get_object_or_404(visible_items(context["project"]).select_for_update(of=("self",)), pk=pk)
        meta = AgileWorkItem.objects.filter(issue=issue).first()
        if data["version"] != (meta.version if meta else 0) or data["expected_state"] != issue.state_id:
            return Response({"detail": "This card changed. Refresh the board before moving it."}, status=409)
        config = configuration(context["project"])
        if meta is None:
            meta = AgileWorkItem(
                project=context["project"], issue=issue, kind="task" if issue.parent_id else "story", version=0
            )
        changes = {}
        if "lane" in data:
            lane = data["lane"]
            if lane and lane not in {option["id"] for option in config.lanes}:
                raise serializers.ValidationError({"lane": "Choose a configured swimlane."})
            if lane != meta.lane:
                changes["lane"] = {"before": meta.lane, "after": lane}
                meta.lane = lane
        if "state_id" in data:
            state = get_object_or_404(State, pk=data["state_id"], project=context["project"])
            if (
                state.group == "triage"
                or config.workflows.get(meta.kind)
                and str(state.id) not in config.workflows[meta.kind]
            ):
                raise serializers.ValidationError({"state_id": "This state is outside the classification's workflow."})
            if state.pk != issue.state_id:
                changes["state"] = {"before": issue.state.name if issue.state else None, "after": state.name}
                IssueActivity.objects.create(
                    project=context["project"],
                    issue=issue,
                    actor=request.user,
                    field="state",
                    verb="updated",
                    old_value=issue.state.name if issue.state else None,
                    old_identifier=issue.state_id,
                    new_value=state.name,
                    new_identifier=state.pk,
                    epoch=timezone.now().timestamp(),
                    comment="Moved from the planning board.",
                )
                issue.state = state
                issue.completed_at = timezone.now() if state.group == "completed" else None
        if data.get("archive"):
            issue.archived_at = timezone.localdate()
            changes["archived"] = {"before": False, "after": True}
        issue.save()
        if changes:
            meta.version += 1
            meta.updated_by = request.user
            if meta._state.adding:
                meta.created_by = request.user
            meta.save(disable_auto_set_user=True)
            AgileChange.objects.create(
                project=context["project"], issue=issue, version=meta.version, changes=changes, created_by=request.user
            )
        if data.get("anchor_id"):
            reorder_items(context["project"], request.user, issue.pk, data["anchor_id"], data["position"], "kanban")
        capture(context["project"])
        if issue.archived_at:
            return Response({"archived": True})
        return Response(item_data(item_query(context["project"], request.user).get(pk=pk)))


class AgileArchiveEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        page = serializers.IntegerField(min_value=1).run_validation(request.query_params.get("page", 1))
        query = (
            Issue.objects.filter(project=context["project"], archived_at__isnull=False, is_draft=False)
            .select_related("project")
            .order_by("-archived_at", "-updated_at", "id")
        )
        count = query.count()
        offset = (page - 1) * 50
        return Response(
            {
                "count": count,
                "next_page": page + 1 if offset + 50 < count else None,
                "results": [
                    {
                        "id": str(issue.id),
                        "name": issue.name,
                        "identifier": f"{issue.project.identifier}-{issue.sequence_id}",
                        "archived_at": issue.archived_at,
                    }
                    for issue in query[offset : offset + 50]
                ],
            }
        )

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        pk = serializers.UUIDField().run_validation(request.data.get("issue_id"))
        issue = get_object_or_404(
            Issue.objects.select_for_update(), project=context["project"], pk=pk, archived_at__isnull=False
        )
        issue.archived_at = None
        issue.save(update_fields=["archived_at", "updated_at"])
        meta = AgileWorkItem.objects.filter(issue=issue).first()
        if meta:
            meta.version += 1
            meta.save(update_fields=["version", "updated_at"])
        AgileChange.objects.create(
            project=context["project"],
            issue=issue,
            version=meta.version if meta else 0,
            changes={"archived": {"before": True, "after": False}},
            created_by=request.user,
        )
        capture(context["project"])
        return Response({"restored": True})


class AgileReportsEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        project = context["project"]
        config = configuration(project)
        scope = request.query_params.get("cycle", "project")
        query = visible_items(project)
        if scope != "project":
            cycle = get_object_or_404(Cycle, pk=serializers.UUIDField().run_validation(scope), project=project)
            query = query.filter(issue_cycle__cycle=cycle, issue_cycle__deleted_at__isnull=True)
        current = totals(query, config.estimation_roles)
        snapshots = list(
            AgileSnapshot.objects.filter(project=project, scope=scope).order_by("day").values("day", "totals")
        )
        velocity = []
        for cycle in Cycle.objects.filter(project=project, archived_at__isnull=True).order_by("-start_date", "id")[:24]:
            velocity.append(
                {
                    "id": str(cycle.id),
                    "name": cycle.name,
                    "start_date": cycle.start_date,
                    "end_date": cycle.end_date,
                    **totals(
                        visible_items(project).filter(issue_cycle__cycle=cycle, issue_cycle__deleted_at__isnull=True),
                        config.estimation_roles,
                    ),
                }
            )
        ended = [
            Decimal(row["completed_points"]) for row in velocity if row["end_date"] and row["end_date"] < timezone.now()
        ]
        average = sum(ended, Decimal(0)) / len(ended) if ended else None
        remaining = Decimal(current["points"]) - Decimal(current["completed_points"])
        return Response(
            {
                "current": current,
                "snapshots": snapshots,
                "velocity": velocity,
                "average_velocity": str(average) if average is not None else None,
                "forecast_sprints": str((remaining / average).quantize(Decimal("0.1")))
                if average and average > 0
                else None,
                "recorded_from": snapshots[0]["day"] if snapshots else None,
            }
        )

    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        capture(context["project"])
        return self.get(request, slug, project_id)


class AgileTimelineEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        page = serializers.IntegerField(min_value=1).run_validation(request.query_params.get("page", 1))
        query = (
            IssueActivity.objects.filter(
                project=context["project"], issue__isnull=False, issue__deleted_at__isnull=True
            )
            .select_related("actor", "issue", "issue__project")
            .order_by("-created_at", "-id")
        )
        offset, count = (page - 1) * 50, query.count()
        return Response(
            {
                "count": count,
                "next_page": page + 1 if offset + 50 < count else None,
                "results": [
                    {
                        "id": str(row.id),
                        "created_at": row.created_at,
                        "actor": row.actor.display_name if row.actor else "Former member",
                        "verb": row.verb,
                        "field": row.field,
                        "old_value": row.old_value,
                        "new_value": row.new_value,
                        "issue_id": str(row.issue_id),
                        "name": row.issue.name,
                        "identifier": f"{row.issue.project.identifier}-{row.issue.sequence_id}",
                    }
                    for row in query[offset : offset + 50]
                ],
            }
        )
