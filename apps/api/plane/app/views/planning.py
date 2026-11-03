from django.db import transaction
from django.db.models import Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils.html import escape
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.planning import (
    PlanningWorkItemSerializer,
    ProjectGoalSerializer,
    ProjectIdeaSerializer,
)
from plane.app.views.base import BaseAPIView
from plane.db.models import Issue, Project, ProjectGoal, ProjectIdea, ProjectMember, WorkspaceMember


class PlanningFilters(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, default=1)
    page_size = serializers.IntegerField(min_value=1, max_value=200, default=50)
    search = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class ProjectPlanningEndpoint(BaseAPIView):
    def get_context(self, request, slug, project_id):
        project = get_object_or_404(Project, pk=project_id, workspace__slug=slug, archived_at__isnull=True)
        membership = ProjectMember.objects.filter(
            project=project, member=request.user, is_active=True, role__gte=15
        ).first()
        if (
            not membership
            or not WorkspaceMember.objects.filter(
                workspace=project.workspace, member=request.user, is_active=True, role__gte=15
            ).exists()
        ):
            raise PermissionDenied("You must be an active workspace and project member to use this feature.")
        return {"project": project, "membership": membership, "request": request}

    def check_edit(self, obj, context):
        if context["membership"].role < 20 and obj.created_by_id != context["request"].user.id:
            raise PermissionDenied("Only the creator or a project administrator can change this item.")


class PlanningListEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = PlanningFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        query = self.model.objects.filter(project=context["project"])
        if params["search"]:
            query = query.filter(title__icontains=params["search"])
        if self.model == ProjectGoal:
            query = query.prefetch_related(
                Prefetch(
                    "issues", queryset=Issue.issue_objects.select_related("state", "project"), to_attr="visible_issues"
                )
            )
        else:
            query = query.select_related("issue__project", "issue__state")
        count = query.count()
        offset = (params["page"] - 1) * params["page_size"]
        return Response(
            {
                "results": self.serializer(
                    query[offset : offset + params["page_size"]], many=True, context=context
                ).data,
                "count": count,
                "next_page": params["page"] + 1 if offset + params["page_size"] < count else None,
            }
        )

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        serializer = self.serializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PlanningDetailEndpoint(ProjectPlanningEndpoint):
    http_method_names = ["patch", "delete", "options"]

    @transaction.atomic
    def patch(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        obj = get_object_or_404(self.model.objects.select_for_update(), pk=pk, project=context["project"])
        self.check_edit(obj, context)
        serializer = self.serializer(obj, data=request.data, partial=True, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        if (
            self.model == ProjectIdea
            and obj.issue_id
            and obj.goal_id
            and ProjectGoal.objects.filter(pk=obj.goal_id).exists()
        ):
            obj.goal.issues.add(obj.issue_id)
        return Response(serializer.data)

    def delete(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        obj = get_object_or_404(self.model, pk=pk, project=context["project"])
        self.check_edit(obj, context)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProjectGoalEndpoint(PlanningListEndpoint):
    model = ProjectGoal
    serializer = ProjectGoalSerializer


class ProjectGoalDetailEndpoint(PlanningDetailEndpoint):
    model = ProjectGoal
    serializer = ProjectGoalSerializer


class ProjectIdeaEndpoint(PlanningListEndpoint):
    model = ProjectIdea
    serializer = ProjectIdeaSerializer


class ProjectIdeaDetailEndpoint(PlanningDetailEndpoint):
    model = ProjectIdea
    serializer = ProjectIdeaSerializer


class ProjectIdeaConvertEndpoint(ProjectPlanningEndpoint):
    @transaction.atomic
    def post(self, request, slug, project_id, pk):
        context = self.get_context(request, slug, project_id)
        idea = get_object_or_404(ProjectIdea.objects.select_for_update(), pk=pk, project=context["project"])
        self.check_edit(idea, context)
        if idea.issue_id:
            if not Issue.issue_objects.filter(pk=idea.issue_id).exists():
                raise serializers.ValidationError(
                    {"detail": "The linked work item is archived or deleted. Restore it first."}
                )
            return Response(ProjectIdeaSerializer(idea, context=context).data)
        issue = Issue(
            project=context["project"],
            name=idea.title,
            description_html=f"<p>{escape(idea.description).replace(chr(10), '<br>')}</p>",
            created_by=request.user,
        )
        issue.save(disable_auto_set_user=True)
        idea.issue = issue
        idea.status = ProjectIdea.Status.ACCEPTED
        idea.updated_by = request.user
        idea.save(disable_auto_set_user=True)
        if idea.goal_id and ProjectGoal.objects.filter(pk=idea.goal_id).exists():
            idea.goal.issues.add(issue)
        return Response(ProjectIdeaSerializer(idea, context=context).data, status=status.HTTP_201_CREATED)


class PlanningWorkItemEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = PlanningFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        items = Issue.issue_objects.filter(project=context["project"]).select_related("state", "project")
        if params["search"]:
            condition = Q(name__icontains=params["search"])
            if (
                params["search"].isascii()
                and params["search"].isdigit()
                and int(params["search"]) <= 9223372036854775807
            ):
                condition |= Q(sequence_id=int(params["search"]))
            items = items.filter(condition)
        offset = (params["page"] - 1) * params["page_size"]
        return Response(
            {
                "results": PlanningWorkItemSerializer(
                    items.order_by("-created_at")[offset : offset + params["page_size"]], many=True
                ).data,
                "count": items.count(),
            }
        )
