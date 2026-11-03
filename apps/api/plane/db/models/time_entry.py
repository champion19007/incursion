# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from .project import ProjectBaseModel


class TimeEntry(ProjectBaseModel):
    issue = models.ForeignKey("db.Issue", on_delete=models.CASCADE, related_name="time_entries")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="time_entries")
    spent_on = models.DateField()
    duration_minutes = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(1440)])
    note = models.CharField(max_length=2000, blank=True, default="")

    class Meta:
        db_table = "time_entries"
        ordering = ("-spent_on", "-created_at")
        indexes = [models.Index(fields=["project", "user", "spent_on"], name="time_entry_project_user_date")]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(duration_minutes__gte=1, duration_minutes__lte=1440),
                name="time_entry_duration_in_range",
            )
        ]
