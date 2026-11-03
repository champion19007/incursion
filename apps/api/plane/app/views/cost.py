from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import DecimalField, ExpressionWrapper, F, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.cost import BudgetSerializer, CostRateSerializer, ExpenseSerializer
from plane.app.views.board import page_response
from plane.app.views.planning import PlanningFilters, ProjectPlanningEndpoint
from plane.db.models import (
    Project,
    ProjectBudget,
    ProjectCostRate,
    ProjectExpense,
    ProjectMember,
    TimeEntry,
    WorkspaceMember,
)


class CostFilters(PlanningFilters):
    start_date = serializers.DateField(required=False)
    end_date = serializers.DateField(required=False)

    def validate(self, attrs):
        if attrs.get("start_date") and attrs.get("end_date") and attrs["start_date"] > attrs["end_date"]:
            raise serializers.ValidationError("Start date must be on or before end date.")
        return attrs


def money(value):
    return str(Decimal(value or 0).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


class ProjectCostEndpoint(ProjectPlanningEndpoint):
    def cost_context(self, request, slug, project_id, lock=False):
        context = self.get_context(request, slug, project_id)
        if context["membership"].role < 20:
            raise PermissionDenied("Only project administrators can manage budgets, rates and expenses.")
        if lock:
            context["project"] = Project.objects.select_for_update().get(pk=project_id)
        return context


class ProjectBudgetEndpoint(ProjectCostEndpoint):
    def get(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id)
        project = context["project"]
        filters = CostFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        budget = ProjectBudget.objects.filter(project=project).first()
        members = (
            ProjectMember.objects.filter(
                project=project,
                is_active=True,
                role__gte=15,
                member_id__in=WorkspaceMember.objects.filter(
                    workspace=project.workspace, is_active=True, role__gte=15
                ).values("member_id"),
            )
            .select_related("member")
            .order_by("member__display_name", "id")[:200]
        )
        contributors = [{"id": str(row.member_id), "name": row.member.display_name} for row in members]
        if budget is None:
            return Response({"budget": None, "contributors": contributors, "summary": None})
        entries = TimeEntry.objects.filter(project=project, issue__deleted_at__isnull=True)
        expenses = ProjectExpense.objects.filter(project=project)
        for field, lookup in (("start_date", "gte"), ("end_date", "lte")):
            if field in params:
                entries = entries.filter(**{f"spent_on__{lookup}": params[field]})
                expenses = expenses.filter(**{f"spent_on__{lookup}": params[field]})
        rates = ProjectCostRate.objects.filter(
            project=project, member_id=OuterRef("user_id"), effective_from__lte=OuterRef("spent_on")
        ).order_by("-effective_from")
        entries = entries.annotate(applied_rate=Subquery(rates.values("hourly_rate")[:1]))
        zero = Value(Decimal(0), output_field=DecimalField(max_digits=24, decimal_places=8))
        priced = entries.annotate(
            cost=ExpressionWrapper(
                F("duration_minutes") * Coalesce(F("applied_rate"), zero) / Value(Decimal(60)),
                output_field=DecimalField(max_digits=24, decimal_places=8),
            )
        )
        labor = Decimal(priced.aggregate(total=Sum("cost"))["total"] or 0)
        expense_total = Decimal(expenses.aggregate(total=Sum("amount"))["total"] or 0)
        known_cost = labor + expense_total
        return Response(
            {
                "budget": BudgetSerializer(budget).data,
                "contributors": contributors,
                "summary": {
                    "labor_cost": money(labor),
                    "expense_cost": money(expense_total),
                    "known_cost": money(known_cost),
                    "remaining": money(budget.planned_amount - known_cost),
                    "minutes": entries.aggregate(total=Sum("duration_minutes"))["total"] or 0,
                    "unpriced_minutes": entries.filter(applied_rate__isnull=True).aggregate(
                        total=Sum("duration_minutes")
                    )["total"]
                    or 0,
                    "start_date": params.get("start_date"),
                    "end_date": params.get("end_date"),
                },
            }
        )

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id, lock=True)
        budget = ProjectBudget.objects.filter(project=context["project"]).first()
        serializer = BudgetSerializer(budget, data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        if budget:
            serializer.save(updated_by=request.user)
        else:
            serializer.save(project=context["project"], created_by=request.user)
        return Response(serializer.data)


class CostRateEndpoint(ProjectCostEndpoint):
    def get(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id)
        filters = PlanningFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        query = ProjectCostRate.objects.filter(project=context["project"]).select_related("member")
        return page_response(query, CostRateSerializer, context, filters.validated_data)

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id, lock=True)
        if not ProjectBudget.objects.filter(project=context["project"]).exists():
            raise serializers.ValidationError({"detail": "Set the budget currency before adding rates."})
        serializer = CostRateSerializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class CostRateDetailEndpoint(ProjectCostEndpoint):
    http_method_names = ["delete", "options"]

    @transaction.atomic
    def delete(self, request, slug, project_id, pk):
        context = self.cost_context(request, slug, project_id, lock=True)
        rate = get_object_or_404(ProjectCostRate, pk=pk, project=context["project"])
        rate.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExpenseEndpoint(ProjectCostEndpoint):
    def get(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id)
        filters = CostFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        params = filters.validated_data
        query = ProjectExpense.objects.filter(project=context["project"])
        if params["search"]:
            query = query.filter(description__icontains=params["search"])
        if "start_date" in params:
            query = query.filter(spent_on__gte=params["start_date"])
        if "end_date" in params:
            query = query.filter(spent_on__lte=params["end_date"])
        return page_response(query, ExpenseSerializer, context, params)

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.cost_context(request, slug, project_id, lock=True)
        if not ProjectBudget.objects.filter(project=context["project"]).exists():
            raise serializers.ValidationError({"detail": "Set the budget currency before adding expenses."})
        serializer = ExpenseSerializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class ExpenseDetailEndpoint(ProjectCostEndpoint):
    http_method_names = ["patch", "delete", "options"]

    @transaction.atomic
    def patch(self, request, slug, project_id, pk):
        context = self.cost_context(request, slug, project_id, lock=True)
        expense = get_object_or_404(ProjectExpense, pk=pk, project=context["project"])
        serializer = ExpenseSerializer(expense, data=request.data, partial=True, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, slug, project_id, pk):
        context = self.cost_context(request, slug, project_id, lock=True)
        expense = get_object_or_404(ProjectExpense, pk=pk, project=context["project"])
        expense.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
