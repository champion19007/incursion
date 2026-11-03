from django.urls import path

from plane.app.views.planning import (
    PlanningWorkItemEndpoint,
    ProjectGoalDetailEndpoint,
    ProjectGoalEndpoint,
    ProjectIdeaConvertEndpoint,
    ProjectIdeaDetailEndpoint,
    ProjectIdeaEndpoint,
)


base = "workspaces/<str:slug>/projects/<uuid:project_id>/"
urlpatterns = [
    path(f"{base}goals/", ProjectGoalEndpoint.as_view(), name="project-goals"),
    path(f"{base}goals/<uuid:pk>/", ProjectGoalDetailEndpoint.as_view(), name="project-goal-detail"),
    path(f"{base}ideas/", ProjectIdeaEndpoint.as_view(), name="project-ideas"),
    path(f"{base}ideas/<uuid:pk>/", ProjectIdeaDetailEndpoint.as_view(), name="project-idea-detail"),
    path(f"{base}ideas/<uuid:pk>/convert/", ProjectIdeaConvertEndpoint.as_view(), name="project-idea-convert"),
    path(f"{base}planning/work-items/", PlanningWorkItemEndpoint.as_view(), name="planning-work-items"),
]
