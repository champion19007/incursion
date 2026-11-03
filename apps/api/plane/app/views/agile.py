import csv
import re
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Exists, FloatField, OuterRef, Prefetch, Q, Subquery, Value
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.agile import (
    AgileAssignment,
    AgileBulkCreate,
    AgileConfigurationInput,
    AgileFilters,
    AgileItemInput,
    agile_project_ids,
)
from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db.models import (
    AgileChange,
    AgileConfiguration,
    AgileWorkItem,
    Cycle,
    CycleIssue,
    Issue,
    IssueActivity,
    IssueVote,
    Project,
    ProjectMember,
    State,
)


def configuration(project):
    return AgileConfiguration.objects.filter(project=project).first() or AgileConfiguration(project=project, version=0)


def visible_items(project):
    return Issue.issue_objects.filter(project=project)


def priority_option(config, option_id):
    return next((option for option in config.priorities if option["id"] == option_id), None)


def priority_label(config, item):
    """A custom priority name applies only while its native level still matches the work item."""
    option = priority_option(config, item["agile_priority"])
    return option["name"] if option and option["level"] == item["priority"] else item["priority"]


def item_query(project, user):
    allowed = agile_project_ids(project, user)
    children = Issue.issue_objects.filter(project_id__in=allowed).filter(
        agile_details__epics=OuterRef("pk"), agile_details__deleted_at__isnull=True
    )
    return (
        visible_items(project)
        .annotate(
            epic_total=Subquery(
                children.order_by()
                .values("agile_details__epics")
                .annotate(total=Count("pk", distinct=True))
                .values("total")[:1]
            ),
            epic_completed=Subquery(
                children.filter(state__group="completed")
                .order_by()
                .values("agile_details__epics")
                .annotate(total=Count("pk", distinct=True))
                .values("total")[:1]
            ),
        )
        .select_related("project", "state", "parent")
        .prefetch_related(
            Prefetch(
                "agile_details",
                queryset=AgileWorkItem.objects.prefetch_related(
                    Prefetch("epics", queryset=Issue.issue_objects.filter(project_id__in=allowed))
                ),
                to_attr="agile_meta",
            ),
            Prefetch(
                "issue_cycle",
                queryset=CycleIssue.objects.filter(cycle__deleted_at__isnull=True).select_related("cycle"),
                to_attr="agile_cycles",
            ),
            "assignees",
            "labels",
        )
    )


def item_data(issue):
    meta = issue.agile_meta[0] if issue.agile_meta else None
    points = meta.role_points if meta else {}
    values = [Decimal(value) for value in points.values() if value is not None]
    return {
        "id": str(issue.id),
        "name": issue.name,
        "identifier": f"{issue.project.identifier}-{issue.sequence_id}",
        "state_id": str(issue.state_id) if issue.state_id else None,
        "state_name": issue.state.name if issue.state else "No state",
        "state_group": issue.state.group if issue.state else "backlog",
        "parent_id": str(issue.parent_id) if issue.parent_id else None,
        "parent_name": issue.parent.name if issue.parent_id and issue.parent.project_id == issue.project_id else None,
        "parent_identifier": f"{issue.project.identifier}-{issue.parent.sequence_id}"
        if issue.parent_id and issue.parent.project_id == issue.project_id
        else None,
        "priority": issue.priority,
        "target_date": issue.target_date,
        "updated_at": issue.updated_at,
        "state_color": issue.state.color if issue.state else "",
        "assignees": [{"id": str(person.id), "name": person.display_name} for person in issue.assignees.all()],
        "labels": [{"id": str(label.id), "name": label.name, "color": label.color} for label in issue.labels.all()],
        "kind": meta.kind if meta else "task" if issue.parent_id else "story",
        "issue_type": meta.issue_type if meta else "",
        "severity": meta.severity if meta else "normal",
        "agile_priority": meta.priority if meta else "",
        "blocked_note": meta.blocked_note if meta else "",
        "client_requirement": meta.client_requirement if meta else False,
        "team_requirement": meta.team_requirement if meta else False,
        "is_iocaine": meta.is_iocaine if meta else False,
        "lane": meta.lane if meta else "",
        "role_points": points,
        "total_role_points": str(sum(values)) if values else None,
        "linked_items": issue.epic_total or 0,
        "completed_linked_items": issue.epic_completed or 0,
        "unestimated_roles": sum(value is None for value in points.values()),
        "attributes": meta.attributes if meta else {},
        "version": meta.version if meta else 0,
        "epic_ids": [
            str(epic.id)
            for epic in meta.epics.all()
            if epic.deleted_at is None and epic.archived_at is None and not epic.is_draft
        ]
        if meta
        else [],
        "cycles": [{"id": str(link.cycle_id), "name": link.cycle.name} for link in issue.agile_cycles],
    }


class AgileConfigurationEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        project = context["project"]
        config = configuration(project)
        counts = {
            str(row["state_id"]): row["count"]
            for row in visible_items(project).values("state_id").annotate(count=Count("id"))
        }
        lane_counts = {}
        lane_rows = (
            visible_items(project)
            .annotate(
                agile_lane=Coalesce(
                    Subquery(AgileWorkItem.objects.filter(issue=OuterRef("pk")).values("lane")[:1]), Value("")
                )
            )
            .values("agile_lane", "state_id")
            .annotate(count=Count("id"))
        )
        for row in lane_rows:
            lane_counts.setdefault(row["agile_lane"], {})[str(row["state_id"])] = row["count"]
        return Response(
            {
                "version": config.version,
                "lanes": config.lanes,
                "estimation_roles": config.estimation_roles,
                "custom_fields": config.custom_fields,
                "wip_limits": config.wip_limits,
                "severities": config.severities,
                "priorities": config.priorities,
                "workflows": config.workflows,
                "roles": config.roles,
                "issue_types": config.issue_types,
                "members": [
                    {"id": str(member.member_id), "name": member.member.display_name, "role": member.role}
                    for member in ProjectMember.objects.filter(
                        project=project, is_active=True, role__gte=15
                    ).select_related("member")
                ],
                "lane_counts": lane_counts,
                "can_configure": context["membership"].role >= 20,
                "states": [
                    {
                        "id": str(state.id),
                        "name": state.name,
                        "group": state.group,
                        "color": state.color,
                        "count": counts.get(str(state.id), 0),
                    }
                    for state in State.objects.filter(project=project)
                    .exclude(group="triage")
                    .order_by("sequence", "id")
                ],
            }
        )

    @transaction.atomic
    def patch(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        if context["membership"].role < 20:
            raise PermissionDenied("Only project administrators can configure agile planning.")
        Project.objects.select_for_update().get(pk=project_id)
        config = configuration(context["project"])
        serializer = AgileConfigurationInput(data=request.data, context={**context, "config": config})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.pop("version") != config.version:
            return Response({"detail": "Configuration changed. Reload it before saving."}, status=409)
        for key, value in data.items():
            setattr(config, key, value)
        config.version += 1
        config.save()
        return self.get(request, slug, project_id)


class AgileItemEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        return Response(item_data(get_object_or_404(item_query(context["project"], request.user), pk=pk)))

    @transaction.atomic
    def patch(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        Project.objects.select_for_update().get(pk=project_id)
        issue = get_object_or_404(visible_items(context["project"]).select_for_update(of=("self",)), pk=pk)
        meta = AgileWorkItem.objects.filter(issue=issue).first()
        config = configuration(context["project"])
        serializer = AgileItemInput(
            data=request.data, context={**context, "config": config, "issue": issue, "meta": meta}
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data.pop("version") != (meta.version if meta else 0):
            return Response({"detail": "This item's agile properties changed. Reload before saving."}, status=409)
        if meta is None:
            meta = AgileWorkItem(
                project=context["project"], issue=issue, kind="task" if issue.parent_id else "story", version=0
            )
        epics = data.pop("epic_ids", None)
        changes = {}
        for key, value in data.items():
            if key in ("attributes", "role_points"):
                value = {**getattr(meta, key), **value}
            if getattr(meta, key) != value:
                changes[key] = {"before": getattr(meta, key), "after": value}
            setattr(meta, key, value)
        if data.get("kind") in ("story", "epic") and issue.parent_id:
            previous_parent = issue.parent
            issue.parent = None
            issue.save(update_fields=["parent", "updated_at"])
            IssueActivity.objects.create(
                project=context["project"],
                issue=issue,
                actor=request.user,
                verb="deleted",
                field="parent",
                old_identifier=previous_parent.pk,
                old_value=previous_parent.name,
                comment="Promoted to a top-level work item from Agile planning.",
                epoch=timezone.now().timestamp(),
            )
        if data.get("priority"):
            level = priority_option(config, data["priority"])["level"]
            if issue.priority != level:
                IssueActivity.objects.create(
                    project=context["project"],
                    issue=issue,
                    actor=request.user,
                    verb="updated",
                    field="priority",
                    old_value=issue.priority,
                    new_value=level,
                    comment="Set from an Agile priority.",
                    epoch=timezone.now().timestamp(),
                )
                issue.priority = level
                issue.save(update_fields=["priority", "updated_at"])
        meta.version += 1
        if meta._state.adding:
            meta.created_by = request.user
        else:
            meta.updated_by = request.user
        meta.save(disable_auto_set_user=True)
        if epics is not None:
            editable_epics = Issue.issue_objects.filter(
                project_id__in=agile_project_ids(context["project"], request.user)
            )
            old_ids = sorted(
                str(value)
                for value in meta.epics.filter(pk__in=editable_epics.values("pk")).values_list("id", flat=True)
            )
            if old_ids != sorted(str(value) for value in epics):
                changes["epic_ids"] = {"before": old_ids, "after": sorted(str(value) for value in epics)}
            inaccessible = list(meta.epics.exclude(pk__in=editable_epics.values("pk")).values_list("pk", flat=True))
            meta.epics.set([*epics, *inaccessible])
        if changes:
            change = AgileChange(
                project=context["project"], issue=issue, version=meta.version, changes=changes, created_by=request.user
            )
            change.save(disable_auto_set_user=True)
        return Response(item_data(item_query(context["project"], request.user).get(pk=pk)))


class AgileHistoryEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        get_object_or_404(visible_items(context["project"]), pk=pk)
        filters = AgileFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        page = filters.validated_data["page"]
        query = AgileChange.objects.filter(issue_id=pk, project=context["project"]).select_related("created_by")
        count = query.count()
        offset = (page - 1) * 50
        allowed_epics = set(
            str(value)
            for value in Issue.issue_objects.filter(
                project_id__in=agile_project_ids(context["project"], request.user),
                agile_details__kind="epic",
                agile_details__deleted_at__isnull=True,
            ).values_list("pk", flat=True)
        )

        def visible_changes(changes):
            result = dict(changes)
            if "epic_ids" in result:
                result["epic_ids"] = {
                    key: [value for value in values if value in allowed_epics]
                    for key, values in result["epic_ids"].items()
                }
            return result

        return Response(
            {
                "count": count,
                "next_page": page + 1 if offset + 50 < count else None,
                "results": [
                    {
                        "id": str(change.id),
                        "version": change.version,
                        "created_at": change.created_at,
                        "actor": change.created_by.display_name if change.created_by else "Former member",
                        "changes": visible_changes(change.changes),
                    }
                    for change in query[offset : offset + 50]
                ],
            }
        )


class AgileVoteEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        issue = get_object_or_404(visible_items(context["project"]), pk=pk)
        votes = IssueVote.objects.filter(issue=issue, vote=1)
        return Response({"votes": votes.count(), "voted": votes.filter(actor=request.user).exists()})

    @transaction.atomic
    def post(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        issue = get_object_or_404(visible_items(context["project"]).select_for_update(of=("self",)), pk=pk)
        IssueVote.objects.update_or_create(
            issue=issue, actor=request.user, defaults={"project": context["project"], "vote": 1}
        )
        return self.get(request, slug, project_id, pk)

    @transaction.atomic
    def delete(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        issue = get_object_or_404(visible_items(context["project"]).select_for_update(of=("self",)), pk=pk)
        IssueVote.objects.filter(issue=issue, actor=request.user).delete()
        return self.get(request, slug, project_id, pk)


class AgileEpicLookupEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = AgileFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        query = (
            Issue.issue_objects.filter(
                project_id__in=agile_project_ids(context["project"], request.user),
                agile_details__kind="epic",
                agile_details__deleted_at__isnull=True,
            )
            .select_related("project")
            .order_by("name", "id")
        )
        if params["search"]:
            search = params["search"].strip()
            match = re.fullmatch(r"(?:[A-Za-z0-9_]+-|#)?(\d+)", search)
            query = (
                query.filter(Q(name__icontains=search) | Q(sequence_id=int(match.group(1))))
                if match
                else query.filter(name__icontains=search)
            )
        count = query.count()
        offset = (params["page"] - 1) * 50
        return Response(
            {
                "count": count,
                "next_page": params["page"] + 1 if offset + 50 < count else None,
                "results": [
                    {
                        "id": str(issue.id),
                        "name": issue.name,
                        "identifier": f"{issue.project.identifier}-{issue.sequence_id}",
                    }
                    for issue in query[offset : offset + 50]
                ],
            }
        )


class AgileBacklogEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = AgileFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        query = item_query(context["project"], request.user)
        meta = AgileWorkItem.objects.filter(issue=OuterRef("pk"))
        if params["issue_type"]:
            query = query.filter(agile_details__issue_type=params["issue_type"], agile_details__deleted_at__isnull=True)
        if params["kind"]:
            kind = params["kind"]
            match = Q(agile_details__kind=kind, agile_details__deleted_at__isnull=True)
            if kind in ("story", "task"):
                match |= Q(has_meta=False, parent__isnull=kind == "story")
            query = query.annotate(has_meta=Exists(meta)).filter(match)
        if params["cycle"] == "backlog":
            query = query.annotate(
                has_cycle=Exists(CycleIssue.objects.filter(issue=OuterRef("pk"), cycle__deleted_at__isnull=True))
            ).filter(has_cycle=False)
        elif params["cycle"]:
            cycle_id = serializers.UUIDField().to_internal_value(params["cycle"])
            get_object_or_404(Cycle, pk=cycle_id, project=context["project"], archived_at__isnull=True)
            query = query.filter(issue_cycle__cycle_id=cycle_id, issue_cycle__deleted_at__isnull=True)
        if params["search"]:
            search = params["search"].strip()
            match = re.fullmatch(r"(?:[A-Za-z0-9_]+-|#)?(\d+)", search)
            query = (
                query.filter(Q(name__icontains=search) | Q(sequence_id=int(match.group(1))))
                if match
                else query.filter(name__icontains=search)
            )
        if params["lane"]:
            if params["lane"] == "_unassigned":
                query = query.annotate(has_meta=Exists(meta)).filter(
                    Q(has_meta=False) | Q(agile_details__lane="", agile_details__deleted_at__isnull=True)
                )
            else:
                query = query.filter(agile_details__lane=params["lane"], agile_details__deleted_at__isnull=True)
        if params["severity"]:
            match = Q(agile_details__severity=params["severity"], agile_details__deleted_at__isnull=True)
            if params["severity"] == "normal":
                query = query.annotate(has_meta=Exists(meta))
                match |= Q(has_meta=False)
            query = query.filter(match)
        if params["priority"]:
            option = priority_option(configuration(context["project"]), params["priority"])
            query = (
                query.filter(
                    agile_details__priority=option["id"],
                    agile_details__deleted_at__isnull=True,
                    priority=option["level"],
                )
                if option
                else query.none()
            )
        if "blocked" in request.query_params:
            query = query.annotate(is_blocked=Exists(meta.exclude(blocked_note=""))).filter(
                is_blocked=params["blocked"]
            )
        if params.get("state"):
            query = query.filter(state_id=params["state"])
        query = (
            query.annotate(
                agile_rank=Coalesce(
                    Subquery(meta.values(f"{params['order']}_order")[:1]), "sort_order", output_field=FloatField()
                )
            )
            .distinct()
            .order_by("agile_rank", "id")
        )
        count = query.count()
        if params["export"] == "csv":
            if count > 10000:
                raise serializers.ValidationError(
                    {"detail": "Narrow the filters to at most 10,000 work items per export."}
                )
            config = configuration(context["project"])
            response = HttpResponse(content_type="text/csv; charset=utf-8")
            response["Content-Disposition"] = 'attachment; filename="qwertyqas-agile.csv"'
            writer = csv.writer(response)

            def safe(value):
                text = "" if value is None else str(value)
                return "'" + text if text.lstrip().startswith(("=", "+", "-", "@", "\t", "\r", "\n")) else text

            writer.writerow(
                [
                    "Reference",
                    "Title",
                    "Classification",
                    "Issue type",
                    "State",
                    "Priority",
                    "Severity",
                    "Swimlane",
                    "Blocked reason",
                    "Client requirement",
                    "Team requirement",
                    "Cycles",
                    "Due date",
                    "Discipline points",
                    *[safe(role["name"]) for role in config.estimation_roles],
                    *[safe(field["name"]) for field in config.custom_fields],
                ]
            )
            for issue in query.iterator(chunk_size=200):
                item = item_data(issue)
                lane = next((lane["name"] for lane in config.lanes if lane["id"] == item["lane"]), "")
                writer.writerow(
                    [
                        safe(value)
                        for value in [
                            item["identifier"],
                            item["name"],
                            item["kind"],
                            next(
                                (option["name"] for option in config.issue_types if option["id"] == item["issue_type"]),
                                "",
                            ),
                            item["state_name"],
                            priority_label(config, item),
                            next(
                                (option["name"] for option in config.severities if option["id"] == item["severity"]),
                                item["severity"],
                            ),
                            lane,
                            item["blocked_note"],
                            item["client_requirement"],
                            item["team_requirement"],
                            ", ".join(cycle["name"] for cycle in item["cycles"]),
                            item["target_date"],
                            item["total_role_points"],
                            *[item["role_points"].get(role["id"]) for role in config.estimation_roles],
                            *[item["attributes"].get(field["id"]) for field in config.custom_fields],
                        ]
                    ]
                )
            return response
        offset = (params["page"] - 1) * 50
        return Response(
            {
                "results": [item_data(issue) for issue in query[offset : offset + 50]],
                "count": count,
                "next_page": params["page"] + 1 if offset + 50 < count else None,
            }
        )

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        serializer = AgileBulkCreate(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        parent_id = data.get("parent_id")
        if parent_id:
            parent = get_object_or_404(visible_items(context["project"]), pk=parent_id)
            if parent.parent_id or data["kind"] != "task":
                raise serializers.ValidationError({"parent_id": "Choose a top-level work item when adding tasks."})
        created = []
        for name in data["names"]:
            issue = Issue(project=context["project"], name=name, parent_id=parent_id, created_by=request.user)
            issue.save(disable_auto_set_user=True)
            AgileWorkItem.objects.create(project=context["project"], issue=issue, kind=data["kind"])
            created.append(issue.id)
        return Response(
            [
                item_data(issue)
                for issue in item_query(context["project"], request.user).filter(pk__in=created).order_by("sequence_id")
            ],
            status=status.HTTP_201_CREATED,
        )


class AgileAssignEndpoint(ProjectPlanningEndpoint):
    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        Project.objects.select_for_update().get(pk=project_id)
        serializer = AgileAssignment(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        ids = set(data["issue_ids"])
        if visible_items(context["project"]).filter(pk__in=ids).count() != len(ids):
            raise serializers.ValidationError({"issue_ids": "Choose active work items from this project."})
        if data["include_children"]:
            ids.update(visible_items(context["project"]).filter(parent_id__in=ids).values_list("pk", flat=True))
        list(Issue.objects.select_for_update().filter(pk__in=ids).order_by("pk").values_list("pk", flat=True))
        target = data["cycle_id"]
        old_links = list(
            CycleIssue.objects.filter(project=context["project"], issue_id__in=ids).select_related("cycle")
        )
        CycleIssue.objects.filter(project=context["project"], issue_id__in=ids).exclude(cycle_id=target).delete()
        if target:
            for issue_id in ids:
                CycleIssue.objects.get_or_create(project=context["project"], issue_id=issue_id, cycle_id=target)
        target_cycle = Cycle.objects.get(pk=target) if target else None
        old_by_issue = {link.issue_id: link.cycle for link in old_links}
        for issue_id in ids:
            previous = old_by_issue.get(issue_id)
            if (previous.pk if previous else None) == target:
                continue
            IssueActivity.objects.create(
                project=context["project"],
                issue_id=issue_id,
                actor=request.user,
                verb="updated" if previous and target else "created" if target else "deleted",
                field="cycle",
                old_value=previous.name if previous else None,
                new_value=target_cycle.name if target_cycle else None,
                old_identifier=previous.pk if previous else None,
                new_identifier=target,
                comment="Sprint allocation updated from Agile planning.",
                epoch=timezone.now().timestamp(),
            )
        return Response({"updated": len(ids)})


def reorder_items(project, user, issue_id, anchor_id, position, order):
    query = visible_items(project)
    issue = get_object_or_404(query, pk=issue_id)
    anchor = get_object_or_404(query, pk=anchor_id)
    if issue.pk == anchor.pk:
        raise serializers.ValidationError("Choose another work item as the position.")
    field = f"{order}_order"
    ids = list(
        query.annotate(
            agile_rank=Coalesce(
                Subquery(AgileWorkItem.objects.filter(issue=OuterRef("pk")).values(field)[:1]),
                "sort_order",
                output_field=FloatField(),
            )
        )
        .order_by("agile_rank", "id")
        .values_list("id", flat=True)
    )
    ids.remove(issue.pk)
    index = ids.index(anchor.pk) + (position == "after")
    ids.insert(index, issue.pk)
    task_ids = set(query.filter(parent_id__isnull=False).values_list("id", flat=True))
    existing = {meta.issue_id: meta for meta in AgileWorkItem.objects.filter(issue_id__in=ids)}
    new, changed = [], []
    for index, item_id in enumerate(ids):
        meta = existing.get(item_id)
        if meta is None:
            meta = AgileWorkItem(
                issue_id=item_id,
                project=project,
                workspace=project.workspace,
                kind="task" if item_id in task_ids else "story",
                created_by=user,
            )
            new.append(meta)
        else:
            changed.append(meta)
        setattr(meta, field, (index + 1) * 10000)
    AgileWorkItem.objects.bulk_create(new, batch_size=500)
    AgileWorkItem.objects.bulk_update(changed, [field], batch_size=500)


class AgileReorderEndpoint(ProjectPlanningEndpoint):
    @transaction.atomic
    def post(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)

        class Position(serializers.Serializer):
            anchor_id = serializers.UUIDField()
            position = serializers.ChoiceField(choices=("before", "after"))
            order = serializers.ChoiceField(choices=("backlog", "sprint", "kanban"), default="backlog")

        serializer = Position(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        Project.objects.select_for_update().get(pk=project_id)
        reorder_items(context["project"], request.user, pk, data["anchor_id"], data["position"], data["order"])
        return Response({"detail": f"{data['order'].capitalize()} order saved."})


class AgileCyclesEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = AgileFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        cycles = Cycle.objects.filter(project=context["project"], archived_at__isnull=True)
        if params["search"]:
            cycles = cycles.filter(name__icontains=params["search"])
        cycles = cycles.order_by("-start_date", "-created_at", "id")
        count = cycles.count()
        offset = (params["page"] - 1) * 50
        results = []
        for cycle in cycles[offset : offset + 50]:
            items = visible_items(context["project"]).filter(
                issue_cycle__cycle=cycle, issue_cycle__deleted_at__isnull=True
            )
            totals = items.aggregate(
                total=Count("id", distinct=True),
                completed=Count("id", filter=Q(state__group="completed"), distinct=True),
                blocked=Count(
                    "id",
                    filter=Q(agile_details__deleted_at__isnull=True)
                    & ~Q(agile_details__blocked_note="")
                    & Q(agile_details__isnull=False),
                    distinct=True,
                ),
            )
            results.append(
                {
                    "id": str(cycle.id),
                    "name": cycle.name,
                    "start_date": cycle.start_date,
                    "end_date": cycle.end_date,
                    **totals,
                }
            )
        return Response(
            {"results": results, "count": count, "next_page": params["page"] + 1 if offset + 50 < count else None}
        )
