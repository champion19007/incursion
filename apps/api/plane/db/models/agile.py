from django.db import models

from .project import ProjectBaseModel


class AgileConfiguration(ProjectBaseModel):
    lanes = models.JSONField(default=list)
    estimation_roles = models.JSONField(default=list)
    custom_fields = models.JSONField(default=list)
    wip_limits = models.JSONField(default=dict)
    severities = models.JSONField(default=list)
    # Taiga-style named priorities; each maps onto a native work-item priority level.
    priorities = models.JSONField(default=list)
    workflows = models.JSONField(default=dict)
    roles = models.JSONField(default=list)
    issue_types = models.JSONField(default=list)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "agile_configurations"
        constraints = [
            models.UniqueConstraint(
                fields=["project"], condition=models.Q(deleted_at__isnull=True), name="agile_config_project_active"
            )
        ]


class AgileWorkItem(ProjectBaseModel):
    issue = models.ForeignKey("db.Issue", on_delete=models.CASCADE, related_name="agile_details")
    kind = models.CharField(max_length=12, default="story")
    issue_type = models.CharField(max_length=40, blank=True, default="")
    severity = models.CharField(max_length=40, default="normal")
    priority = models.CharField(max_length=40, blank=True, default="")
    blocked_note = models.TextField(max_length=5000, blank=True, default="")
    client_requirement = models.BooleanField(default=False)
    team_requirement = models.BooleanField(default=False)
    is_iocaine = models.BooleanField(default=False)
    lane = models.CharField(max_length=40, blank=True, default="")
    role_points = models.JSONField(default=dict)
    attributes = models.JSONField(default=dict)
    backlog_order = models.FloatField(null=True, blank=True)
    sprint_order = models.FloatField(null=True, blank=True)
    kanban_order = models.FloatField(null=True, blank=True)
    epics = models.ManyToManyField("db.Issue", related_name="agile_epic_children", blank=True)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "agile_work_items"
        constraints = [
            models.UniqueConstraint(
                fields=["issue"], condition=models.Q(deleted_at__isnull=True), name="agile_issue_active"
            )
        ]


class AgileChange(ProjectBaseModel):
    issue = models.ForeignKey("db.Issue", on_delete=models.CASCADE, related_name="agile_changes")
    version = models.PositiveIntegerField()
    changes = models.JSONField(default=dict)

    class Meta:
        db_table = "agile_changes"
        ordering = ("-created_at", "-id")


class AgileSnapshot(ProjectBaseModel):
    day = models.DateField()
    scope = models.CharField(max_length=40, default="project")
    totals = models.JSONField(default=dict)

    class Meta:
        db_table = "agile_snapshots"
        constraints = [
            models.UniqueConstraint(
                fields=["project", "day", "scope"],
                condition=models.Q(deleted_at__isnull=True),
                name="agile_snapshot_scope_day_active",
            )
        ]


class AgileIntegration(ProjectBaseModel):
    provider = models.CharField(max_length=16)
    repository = models.CharField(max_length=255, blank=True)
    secret = models.CharField(max_length=128)
    webhook_url = models.URLField(max_length=1000, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "agile_integrations"


class AgileDelivery(ProjectBaseModel):
    integration = models.ForeignKey(AgileIntegration, on_delete=models.CASCADE, related_name="deliveries")
    event_key = models.CharField(max_length=128)
    event = models.CharField(max_length=80)
    result = models.JSONField(default=dict)

    class Meta:
        db_table = "agile_deliveries"
        constraints = [
            models.UniqueConstraint(
                fields=["integration", "event_key"],
                condition=models.Q(deleted_at__isnull=True),
                name="agile_delivery_unique_event_active",
            )
        ]
