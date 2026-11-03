# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from datetime import timedelta

from django.db.models import Sum
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.time_entry import TimeEntrySerializer, time_entry_today
from plane.app.views.base import BaseAPIView
from plane.db.models import Project, ProjectMember, TimeEntry, WorkspaceMember


class TimeEntryFilters(serializers.Serializer):
    week_start = serializers.DateField(required=False)
    issue_id = serializers.UUIDField(required=False)
    scope = serializers.ChoiceField(choices=("mine", "project"), default="mine")


class ProjectTimeEntryEndpoint(BaseAPIView):
    def get_project(self, request, slug, project_id):
        project = get_object_or_404(Project, pk=project_id, workspace__slug=slug, archived_at__isnull=True)
        membership = ProjectMember.objects.filter(
            project=project,
            workspace=project.workspace,
            member=request.user,
            is_active=True,
            role__gte=15,
        ).first()
        if (
            not membership
            or not WorkspaceMember.objects.filter(
                workspace=project.workspace,
                member=request.user,
                is_active=True,
                role__gte=15,
            ).exists()
        ):
            raise PermissionDenied("You must be an active project member to use time tracking.")
        return project, membership

    def get(self, request, slug, project_id):
        project, membership = self.get_project(request, slug, project_id)
        filters = TimeEntryFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        today = time_entry_today(request)
        start = params.get("week_start", today - timedelta(days=today.weekday()))
        start -= timedelta(days=start.weekday())
        end = start + timedelta(days=7)
        scope = params["scope"]
        if scope == "project" and membership.role < 20:
            raise PermissionDenied("Only project administrators can view the project timesheet.")
        entries = TimeEntry.objects.filter(
            project=project,
            workspace=project.workspace,
            spent_on__gte=start,
            spent_on__lt=end,
            issue__deleted_at__isnull=True,
        ).select_related("issue", "project", "user")
        if scope == "mine":
            entries = entries.filter(user=request.user)
        if "issue_id" in params:
            entries = entries.filter(issue_id=params["issue_id"])
        daily = entries.values("spent_on").annotate(minutes=Sum("duration_minutes")).order_by("spent_on")
        return Response(
            {
                "results": TimeEntrySerializer(entries, many=True).data,
                "total_minutes": entries.aggregate(total=Sum("duration_minutes"))["total"] or 0,
                "daily_totals": {row["spent_on"].isoformat(): row["minutes"] for row in daily},
                "week_start": start.isoformat(),
                "week_end": (end - timedelta(days=1)).isoformat(),
                "scope": scope,
                "can_view_project": membership.role >= 20,
            }
        )

    def post(self, request, slug, project_id):
        project, _ = self.get_project(request, slug, project_id)
        serializer = TimeEntrySerializer(data=request.data, context={"project": project, "request": request})
        serializer.is_valid(raise_exception=True)
        entry = serializer.save(project=project, workspace=project.workspace, user=request.user)
        return Response(TimeEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


class ProjectTimeEntryDetailEndpoint(ProjectTimeEntryEndpoint):
    http_method_names = ["patch", "delete", "options"]

    def get_entry(self, request, slug, project_id, pk):
        project, _ = self.get_project(request, slug, project_id)
        entry = get_object_or_404(TimeEntry, pk=pk, project=project, workspace=project.workspace)
        if entry.user_id != request.user.id:
            raise PermissionDenied("You can only change your own time entries.")
        return project, entry

    def patch(self, request, slug, project_id, pk):
        project, entry = self.get_entry(request, slug, project_id, pk)
        serializer = TimeEntrySerializer(
            entry, data=request.data, partial=True, context={"project": project, "request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, slug, project_id, pk):
        _, entry = self.get_entry(request, slug, project_id, pk)
        entry.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
