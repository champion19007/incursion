from django.urls import path

from plane.app.views.cost import (
    CostRateDetailEndpoint,
    CostRateEndpoint,
    ExpenseDetailEndpoint,
    ExpenseEndpoint,
    ProjectBudgetEndpoint,
)


base = "workspaces/<str:slug>/projects/<uuid:project_id>/"
urlpatterns = [
    path(f"{base}budget/", ProjectBudgetEndpoint.as_view(), name="project-budget"),
    path(f"{base}cost-rates/", CostRateEndpoint.as_view(), name="project-cost-rates"),
    path(f"{base}cost-rates/<uuid:pk>/", CostRateDetailEndpoint.as_view(), name="project-cost-rate"),
    path(f"{base}expenses/", ExpenseEndpoint.as_view(), name="project-expenses"),
    path(f"{base}expenses/<uuid:pk>/", ExpenseDetailEndpoint.as_view(), name="project-expense"),
]
