from django.urls import path

from plane.app.views.board import (
    BoardCardConvertEndpoint,
    BoardCardDetailEndpoint,
    BoardCardEndpoint,
    BoardDetailEndpoint,
    BoardEndpoint,
    BoardTemplateEndpoint,
)


base = "workspaces/<str:slug>/projects/<uuid:project_id>/"
urlpatterns = [
    path(f"{base}boards/", BoardEndpoint.as_view(), name="project-boards"),
    path(f"{base}board-templates/", BoardTemplateEndpoint.as_view(), name="project-board-templates"),
    path(f"{base}boards/<uuid:board_id>/", BoardDetailEndpoint.as_view(), name="project-board"),
    path(f"{base}boards/<uuid:board_id>/cards/", BoardCardEndpoint.as_view(), name="project-board-cards"),
    path(
        f"{base}boards/<uuid:board_id>/cards/<uuid:pk>/", BoardCardDetailEndpoint.as_view(), name="project-board-card"
    ),
    path(
        f"{base}boards/<uuid:board_id>/cards/<uuid:pk>/convert/",
        BoardCardConvertEndpoint.as_view(),
        name="project-board-card-convert",
    ),
]
