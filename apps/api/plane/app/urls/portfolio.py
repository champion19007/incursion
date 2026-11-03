from django.urls import path

from plane.app.views.portfolio import WorkspacePortfolioEndpoint


urlpatterns = [
    path("workspaces/<str:slug>/portfolio/", WorkspacePortfolioEndpoint.as_view(), name="workspace-portfolio")
]
