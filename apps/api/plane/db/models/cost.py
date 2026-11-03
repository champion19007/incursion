from django.conf import settings
from django.db import models

from .project import ProjectBaseModel


class ProjectBudget(ProjectBaseModel):
    currency = models.CharField(max_length=3)
    planned_amount = models.DecimalField(max_digits=16, decimal_places=2, default=0)

    class Meta:
        db_table = "project_budgets"
        constraints = [
            models.UniqueConstraint(
                fields=["project"], condition=models.Q(deleted_at__isnull=True), name="active_budget_per_project"
            ),
            models.CheckConstraint(condition=models.Q(planned_amount__gte=0), name="budget_amount_nonnegative"),
        ]


class ProjectCostRate(ProjectBaseModel):
    member = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="project_cost_rates")
    hourly_rate = models.DecimalField(max_digits=16, decimal_places=4)
    effective_from = models.DateField()

    class Meta:
        db_table = "project_cost_rates"
        ordering = ("-effective_from", "id")
        constraints = [
            models.UniqueConstraint(
                fields=["project", "member", "effective_from"],
                condition=models.Q(deleted_at__isnull=True),
                name="active_rate_per_member_date",
            ),
            models.CheckConstraint(condition=models.Q(hourly_rate__gte=0), name="cost_rate_nonnegative"),
        ]
        indexes = [models.Index(fields=["project", "member", "effective_from"], name="cost_rate_member_date")]


class ProjectExpense(ProjectBaseModel):
    spent_on = models.DateField()
    amount = models.DecimalField(max_digits=16, decimal_places=2)
    category = models.CharField(max_length=80, blank=True, default="")
    description = models.CharField(max_length=2000)

    class Meta:
        db_table = "project_expenses"
        ordering = ("-spent_on", "-created_at", "id")
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="expense_amount_positive")]
