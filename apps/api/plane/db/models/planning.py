from django.db import models

from .project import ProjectBaseModel


class ProjectGoal(ProjectBaseModel):
    class Status(models.TextChoices):
        PLANNED = "planned", "Planned"
        ACTIVE = "active", "Active"
        ACHIEVED = "achieved", "Achieved"
        ARCHIVED = "archived", "Archived"

    title = models.CharField(max_length=255)
    description = models.TextField(max_length=10000, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PLANNED)
    target_date = models.DateField(null=True, blank=True)
    issues = models.ManyToManyField("db.Issue", related_name="planning_goals", blank=True)

    class Meta:
        db_table = "project_goals"
        ordering = ("-created_at", "id")


class ProjectIdea(ProjectBaseModel):
    class Status(models.TextChoices):
        INBOX = "inbox", "Inbox"
        EXPLORING = "exploring", "Exploring"
        ACCEPTED = "accepted", "Accepted"
        ARCHIVED = "archived", "Archived"

    title = models.CharField(max_length=255)
    description = models.TextField(max_length=10000, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.INBOX)
    goal = models.ForeignKey(ProjectGoal, on_delete=models.SET_NULL, null=True, blank=True, related_name="ideas")
    issue = models.ForeignKey("db.Issue", on_delete=models.SET_NULL, null=True, blank=True, related_name="source_ideas")

    class Meta:
        db_table = "project_ideas"
        ordering = ("-created_at", "id")


class ProjectGoalMetric(ProjectBaseModel):
    goal = models.ForeignKey(ProjectGoal, on_delete=models.CASCADE, related_name="metrics")
    name = models.CharField(max_length=255)
    unit = models.CharField(max_length=40, blank=True, default="")
    start_value = models.DecimalField(max_digits=18, decimal_places=4, default=0)
    target_value = models.DecimalField(max_digits=18, decimal_places=4)
    current_value = models.DecimalField(max_digits=18, decimal_places=4, default=0)

    class Meta:
        db_table = "project_goal_metrics"
        ordering = ("created_at", "id")
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(start_value=models.F("target_value")), name="goal_metric_target_differs"
            )
        ]
