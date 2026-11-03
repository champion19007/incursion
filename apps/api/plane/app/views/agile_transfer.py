from django.db import connection, transaction
from django.db.models import Max, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.views.agile import configuration, visible_items
from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db import models as db
from plane.db.models.issue import IssueAttachment
from plane.utils.uuid import convert_uuid_to_integer


class AgileTransferEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        get_object_or_404(visible_items(context["project"]), pk=pk)
        if context["membership"].role < 20:
            raise PermissionDenied("Project administrators can transfer work.")
        projects = db.Project.objects.filter(
            workspace=context["project"].workspace,
            archived_at__isnull=True,
            project_projectmember__member=request.user,
            project_projectmember__is_active=True,
            project_projectmember__role=20,
            project_projectmember__deleted_at__isnull=True,
        ).exclude(pk=project_id)
        return Response(
            [
                {"id": str(project.id), "name": project.name, "identifier": project.identifier}
                for project in projects.order_by("name", "id")
            ]
        )

    @transaction.atomic
    def post(self, request, slug, project_id, pk):
        source = self.get_context(request, slug, project_id)
        target_id = serializers.UUIDField().run_validation(request.data.get("project_id"))
        target = self.get_context(request, slug, target_id)
        if source["membership"].role < 20 or target["membership"].role < 20:
            raise PermissionDenied("Transfer requires administrator access in both projects.")
        if str(project_id) == str(target_id):
            raise serializers.ValidationError("Choose another project.")
        for project_key in sorted([project_id, target_id], key=str):
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_advisory_xact_lock(%s)", [convert_uuid_to_integer(project_key)])
        list(db.Project.objects.select_for_update().filter(pk__in=[project_id, target_id]).order_by("id"))
        root = get_object_or_404(visible_items(source["project"]).select_for_update(of=("self",)), pk=pk)
        expected = serializers.DateTimeField().run_validation(request.data.get("updated_at"))
        if root.updated_at != expected:
            return Response({"detail": "The work item changed. Reload before transferring."}, status=409)
        descendants, frontier = {root.pk}, {root.pk}
        while frontier:
            frontier = (
                set(db.Issue.objects.filter(project_id=project_id, parent_id__in=frontier).values_list("id", flat=True))
                - descendants
            )
            descendants.update(frontier)
            if len(descendants) > 100:
                raise serializers.ValidationError("Transfer at most 100 work items including descendants at a time.")
        if visible_items(source["project"]).filter(pk__in=descendants).count() != len(descendants):
            raise serializers.ValidationError(
                "Restore archived descendants and publish draft descendants before transferring this story."
            )
        items = list(
            db.Issue.objects.filter(pk__in=descendants)
            .select_for_update(of=("self",))
            .select_related("state")
            .order_by("sequence_id")
        )
        if db.TimeEntry.objects.filter(issue_id__in=descendants).exists():
            raise serializers.ValidationError(
                "This work has logged time. Keep it in its accounting project or export its planning data instead."
            )
        source_config, target_config = configuration(source["project"]), configuration(target["project"])
        for field, limit in (
            ("lanes", 30),
            ("estimation_roles", 20),
            ("custom_fields", 30),
            ("severities", 30),
            ("issue_types", 30),
        ):
            values = {value["id"]: value for value in getattr(target_config, field)}
            for value in getattr(source_config, field):
                if value["id"] in values and values[value["id"]] != value:
                    raise serializers.ValidationError(
                        "The destination has conflicting planning properties. Align the project schemas first."
                    )
                values[value["id"]] = value
            if len(values) > limit:
                raise serializers.ValidationError("The combined configuration exceeds the destination's schema limit.")
            setattr(target_config, field, list(values.values()))
        target_config.version += 1
        target_config.save()
        sequence = db.IssueSequence.objects.filter(project_id=target_id).aggregate(last=Max("sequence"))["last"] or 0
        member_ids = set(
            db.ProjectMember.objects.filter(project_id=target_id, is_active=True).values_list("member_id", flat=True)
        )
        db.CycleIssue.objects.filter(issue_id__in=descendants).delete()
        db.ModuleIssue.objects.filter(issue_id__in=descendants).delete()
        db.IssueRelation.objects.filter(Q(issue_id__in=descendants) | Q(related_issue_id__in=descendants)).delete()
        db.IssueBlocker.objects.filter(Q(block_id__in=descendants) | Q(blocked_by_id__in=descendants)).delete()
        db.ProjectGoal.issues.through.objects.filter(issue_id__in=descendants).delete()
        db.ProjectIdea.objects.filter(issue_id__in=descendants).update(issue=None)
        db.ProjectBoardCard.objects.filter(issue_id__in=descendants).update(issue=None)
        db.IssueAssignee.objects.filter(issue_id__in=descendants).exclude(assignee_id__in=member_ids).delete()
        db.IssueSubscriber.objects.filter(issue_id__in=descendants).exclude(subscriber_id__in=member_ids).delete()
        db.IssueVote.objects.filter(issue_id__in=descendants).exclude(actor_id__in=member_ids).delete()
        IssueAttachment.objects.filter(issue_id__in=descendants).update(project_id=target_id)
        for model_name in (
            "IssueActivity",
            "IssueComment",
            "IssueLink",
            "IssueAssignee",
            "IssueSubscriber",
            "IssueReaction",
            "IssueVote",
            "IssueVersion",
            "IssueDescriptionVersion",
            "AgileWorkItem",
            "AgileChange",
        ):
            model = getattr(db, model_name)
            model.objects.filter(issue_id__in=descendants).update(project_id=target_id)
        comment_ids = db.IssueComment.objects.filter(issue_id__in=descendants).values("id")
        db.FileAsset.objects.filter(Q(issue_id__in=descendants) | Q(comment_id__in=comment_ids)).update(
            project_id=target_id
        )
        links = list(db.IssueLabel.objects.filter(issue_id__in=descendants).select_related("label"))
        db.IssueLabel.objects.filter(issue_id__in=descendants).delete()
        for link in links:
            label, _ = db.Label.objects.get_or_create(
                project_id=target_id,
                workspace=source["project"].workspace,
                name=link.label.name,
                defaults={"color": link.label.color},
            )
            db.IssueLabel.objects.create(project_id=target_id, issue_id=link.issue_id, label=label)
        references = []
        for item in items:
            previous = f"{source['project'].identifier}-{item.sequence_id}"
            state, _ = db.State.objects.get_or_create(
                project_id=target_id,
                name=item.state.name if item.state else "Backlog",
                group=item.state.group if item.state else "backlog",
                defaults={"color": item.state.color if item.state else "#8892a4"},
            )
            sequence += 1
            db.IssueSequence.objects.filter(project_id=project_id, issue=item).update(issue=None, deleted=True)
            item.project = target["project"]
            item.sequence_id = sequence
            item.state = state
            item.estimate_point = None
            item.type = None
            if item.pk == root.pk:
                item.parent = None
            item.save()
            db.IssueSequence.objects.create(project=target["project"], issue=item, sequence=sequence)
            db.AgileWorkItem.objects.filter(issue=item).update(backlog_order=None, sprint_order=None, kanban_order=None)
            current = f"{target['project'].identifier}-{sequence}"
            db.IssueActivity.objects.create(
                project=target["project"],
                issue=item,
                actor=request.user,
                verb="updated",
                field="project",
                old_value=source["project"].name,
                new_value=target["project"].name,
                old_identifier=project_id,
                new_identifier=target_id,
                comment=f"Transferred from {previous} to {current}.",
                epoch=timezone.now().timestamp(),
            )
            references.append({"id": str(item.id), "before": previous, "after": current})
        return Response({"transferred": len(items), "references": references})
