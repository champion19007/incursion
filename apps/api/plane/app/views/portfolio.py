from django.db.models import Count, Exists, IntegerField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.time_entry import time_entry_today
from plane.app.views.base import BaseAPIView
from plane.app.views.planning import PlanningFilters
from plane.db.models import (
    Issue,
    IssueAssignee,
    Project,
    ProjectBoardCard,
    ProjectGoal,
    ProjectMember,
    TimeEntry,
    Workspace,
    WorkspaceMember,
)


class PortfolioFilters(PlanningFilters):
    view = serializers.ChoiceField(choices=("projects", "workload"), default="projects")


def count_by_project(query):
    return Coalesce(
        Subquery(query.order_by().values("project_id").annotate(total=Count("id")).values("total")[:1]),
        Value(0),
        output_field=IntegerField(),
    )


class WorkspacePortfolioEndpoint(BaseAPIView):
    def get(self, request, slug):
        workspace = get_object_or_404(Workspace, slug=slug)
        if not WorkspaceMember.objects.filter(
            workspace=workspace, member=request.user, is_active=True, role__gte=15
        ).exists():
            raise PermissionDenied("Active workspace membership is required to view the portfolio.")
        filters = PortfolioFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        today = time_entry_today(request)
        projects = Project.objects.filter(
            workspace=workspace,
            archived_at__isnull=True,
            id__in=ProjectMember.objects.filter(
                workspace=workspace, member=request.user, is_active=True, role__gte=15
            ).values("project_id"),
        )
        offset = (params["page"] - 1) * params["page_size"]
        if params["view"] == "workload":
            open_issues = Issue.issue_objects.filter(project_id__in=projects.values("id")).exclude(
                state__group__in=("completed", "cancelled")
            )
            workload = IssueAssignee.objects.filter(
                project_id__in=projects.values("id"), issue_id__in=open_issues.values("id")
            )
            if params["search"]:
                workload = workload.filter(assignee__display_name__icontains=params["search"])
            workload = (
                workload.order_by()
                .values("assignee_id", "assignee__display_name")
                .annotate(
                    open_items=Count("issue_id", distinct=True),
                    overdue_items=Count("issue_id", filter=Q(issue__target_date__lt=today), distinct=True),
                    project_count=Count("project_id", distinct=True),
                )
                .order_by("-open_items", "assignee_id")
            )
            count = workload.count()
            results = [
                {
                    "member_id": str(row["assignee_id"]),
                    "member_name": row["assignee__display_name"],
                    "open_items": row["open_items"],
                    "overdue_items": row["overdue_items"],
                    "project_count": row["project_count"],
                }
                for row in workload[offset : offset + params["page_size"]]
            ]
        else:
            if params["search"]:
                projects = projects.filter(
                    Q(name__icontains=params["search"]) | Q(identifier__icontains=params["search"])
                )
            issues = Issue.issue_objects.filter(project_id=OuterRef("pk"))
            goals = ProjectGoal.objects.filter(project_id=OuterRef("pk")).exclude(status="archived")
            admin_memberships = ProjectMember.objects.filter(
                workspace=workspace, member=request.user, is_active=True, role__gte=20
            )
            risks = ProjectBoardCard.objects.filter(
                project_id=OuterRef("pk"),
                is_archived=False,
                board__template="risk",
                board__is_archived=False,
                board__deleted_at__isnull=True,
            ).filter(Q(properties__status__isnull=True) | ~Q(properties__status="Closed"))
            minutes = (
                TimeEntry.objects.filter(project_id=OuterRef("pk"), issue__deleted_at__isnull=True)
                .filter(Q(user=request.user) | Q(project_id__in=admin_memberships.values("project_id")))
                .order_by()
                .values("project_id")
                .annotate(total=Sum("duration_minutes"))
                .values("total")[:1]
            )
            query = projects.annotate(
                project_time_access=Exists(admin_memberships.filter(project_id=OuterRef("pk"))),
                work_items=count_by_project(issues),
                completed_items=count_by_project(issues.filter(state__group="completed")),
                overdue_items=count_by_project(
                    issues.filter(target_date__lt=today).exclude(state__group__in=("completed", "cancelled"))
                ),
                goal_count=count_by_project(goals),
                achieved_goals=count_by_project(goals.filter(status="achieved")),
                open_risks=count_by_project(risks),
                time_minutes=Coalesce(Subquery(minutes), Value(0), output_field=IntegerField()),
            ).order_by("name", "id")
            count = query.count()
            results = [
                {
                    "id": str(project.id),
                    "name": project.name,
                    "identifier": project.identifier,
                    "work_items": project.work_items,
                    "completed_items": project.completed_items,
                    "overdue_items": project.overdue_items,
                    "goal_count": project.goal_count,
                    "achieved_goals": project.achieved_goals,
                    "open_risks": project.open_risks,
                    "time_minutes": project.time_minutes,
                    "time_scope": "project" if project.project_time_access else "mine",
                }
                for project in query[offset : offset + params["page_size"]]
            ]
        return Response(
            {
                "results": results,
                "count": count,
                "next_page": params["page"] + 1 if offset + params["page_size"] < count else None,
                "view": params["view"],
                "today": today.isoformat(),
            }
        )
