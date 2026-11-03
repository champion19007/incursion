# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone
from rest_framework import serializers

from plane.db.models import Issue, TimeEntry


def time_entry_today(request=None):
    zone_name = request.query_params.get("time_zone") if request is not None else None
    if not zone_name:
        return timezone.localdate()
    try:
        zone = ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError):
        raise serializers.ValidationError({"time_zone": "Choose a valid IANA timezone."})
    return timezone.localdate(timezone=zone)


class TimeEntrySerializer(serializers.ModelSerializer):
    issue_id = serializers.UUIDField()
    issue_name = serializers.CharField(source="issue.name", read_only=True)
    sequence_id = serializers.IntegerField(source="issue.sequence_id", read_only=True)
    project_identifier = serializers.CharField(source="project.identifier", read_only=True)
    user_name = serializers.CharField(source="user.display_name", read_only=True)
    duration_minutes = serializers.IntegerField(min_value=1, max_value=1440)

    class Meta:
        model = TimeEntry
        fields = (
            "id",
            "project_id",
            "issue_id",
            "issue_name",
            "sequence_id",
            "project_identifier",
            "user_id",
            "user_name",
            "spent_on",
            "duration_minutes",
            "note",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "project_id", "user_id", "created_at", "updated_at")

    def validate_issue_id(self, value):
        if not Issue.issue_objects.filter(
            pk=value,
            project_id=self.context["project"].id,
            workspace_id=self.context["project"].workspace_id,
        ).exists():
            raise serializers.ValidationError("Choose a work item in this project.")
        return value

    def validate_spent_on(self, value):
        if value > time_entry_today(self.context.get("request")):
            raise serializers.ValidationError("Time cannot be logged for a future date.")
        return value
