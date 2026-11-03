import re
from decimal import Decimal

from rest_framework import serializers

from plane.app.serializers.planning import PlanningSerializer
from plane.app.serializers.time_entry import time_entry_today
from plane.db.models import ProjectBudget, ProjectCostRate, ProjectExpense, ProjectMember, WorkspaceMember


class BudgetSerializer(PlanningSerializer):
    planned_amount = serializers.DecimalField(
        max_digits=16, decimal_places=2, min_value=Decimal(0), max_value=Decimal("1e12")
    )

    class Meta:
        model = ProjectBudget
        fields = ("id", "currency", "planned_amount")
        read_only_fields = ("id",)

    def validate_currency(self, value):
        value = value.upper()
        if not re.fullmatch(r"[A-Z]{3}", value):
            raise serializers.ValidationError("Use a three-letter currency code.")
        if (
            self.instance
            and value != self.instance.currency
            and (
                ProjectCostRate.objects.filter(project=self.instance.project).exists()
                or ProjectExpense.objects.filter(project=self.instance.project).exists()
            )
        ):
            raise serializers.ValidationError(
                "Currency cannot change while rates or expenses exist. No exchange conversion is applied."
            )
        return value


class CostRateSerializer(PlanningSerializer):
    member_id = serializers.UUIDField()
    member_name = serializers.CharField(source="member.display_name", read_only=True)
    hourly_rate = serializers.DecimalField(
        max_digits=16, decimal_places=4, min_value=Decimal(0), max_value=Decimal("1e8")
    )

    class Meta:
        model = ProjectCostRate
        fields = ("id", "member_id", "member_name", "hourly_rate", "effective_from")
        read_only_fields = ("id",)

    def validate_member_id(self, value):
        project = self.context["project"]
        if (
            not ProjectMember.objects.filter(project=project, member_id=value, is_active=True, role__gte=15).exists()
            or not WorkspaceMember.objects.filter(
                workspace=project.workspace, member_id=value, is_active=True, role__gte=15
            ).exists()
        ):
            raise serializers.ValidationError("Choose an active member of this project.")
        return value

    def validate(self, attrs):
        if ProjectCostRate.objects.filter(
            project=self.context["project"], member_id=attrs["member_id"], effective_from=attrs["effective_from"]
        ).exists():
            raise serializers.ValidationError({"effective_from": "A rate already exists for this member on that date."})
        return attrs


class ExpenseSerializer(PlanningSerializer):
    amount = serializers.DecimalField(
        max_digits=16, decimal_places=2, min_value=Decimal("0.01"), max_value=Decimal("1e12")
    )

    class Meta:
        model = ProjectExpense
        fields = ("id", "spent_on", "amount", "category", "description")
        read_only_fields = ("id",)

    def validate_spent_on(self, value):
        if value > time_entry_today(self.context["request"]):
            raise serializers.ValidationError("An actual expense cannot be dated in the future.")
        return value
