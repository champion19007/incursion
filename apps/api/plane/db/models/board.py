from django.db import models

from .project import ProjectBaseModel


class ProjectBoard(ProjectBaseModel):
    name = models.CharField(max_length=255)
    description = models.TextField(max_length=10000, blank=True, default="")
    fields = models.JSONField(default=list)
    template = models.CharField(max_length=40, default="custom")
    is_archived = models.BooleanField(default=False)

    class Meta:
        db_table = "project_boards"
        ordering = ("-created_at", "id")


class ProjectBoardCard(ProjectBaseModel):
    board = models.ForeignKey(ProjectBoard, on_delete=models.CASCADE, related_name="cards")
    title = models.CharField(max_length=255)
    description = models.TextField(max_length=10000, blank=True, default="")
    properties = models.JSONField(default=dict)
    issue = models.ForeignKey("db.Issue", on_delete=models.SET_NULL, null=True, blank=True, related_name="board_cards")
    is_archived = models.BooleanField(default=False)

    class Meta:
        db_table = "project_board_cards"
        ordering = ("created_at", "id")
