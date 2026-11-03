from django.urls import path

from plane.app.views.goal_metric import GoalMetricDetailEndpoint, GoalMetricEndpoint


base = "workspaces/<str:slug>/projects/<uuid:project_id>/goals/<uuid:goal_id>/metrics/"
urlpatterns = [
    path(base, GoalMetricEndpoint.as_view(), name="goal-metrics"),
    path(f"{base}<uuid:pk>/", GoalMetricDetailEndpoint.as_view(), name="goal-metric-detail"),
]
