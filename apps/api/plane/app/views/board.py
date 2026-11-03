from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.html import escape
from rest_framework import serializers, status
from rest_framework.response import Response

from plane.app.serializers.board import BOARD_TEMPLATES, ProjectBoardCardSerializer, ProjectBoardSerializer
from plane.app.views.planning import PlanningFilters, ProjectPlanningEndpoint
from plane.db.models import Issue, ProjectBoard, ProjectBoardCard


def page_response(query, serializer, context, params):
    offset = (params["page"] - 1) * params["page_size"]
    count = query.count()
    return Response(
        {
            "results": serializer(query[offset : offset + params["page_size"]], context=context, many=True).data,
            "count": count,
            "next_page": params["page"] + 1 if offset + params["page_size"] < count else None,
        }
    )


class BoardEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        filters = PlanningFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        query = ProjectBoard.objects.filter(project=context["project"])
        if filters.validated_data["search"]:
            query = query.filter(name__icontains=filters.validated_data["search"])
        return page_response(query, ProjectBoardSerializer, context, filters.validated_data)

    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        serializer = ProjectBoardSerializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BoardDetailEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id, board_id):
        context = self.get_context(request, slug, project_id)
        board = get_object_or_404(ProjectBoard, project=context["project"], pk=board_id)
        return Response(ProjectBoardSerializer(board, context=context).data)

    @transaction.atomic
    def patch(self, request, slug, project_id, board_id):
        context = self.get_context(request, slug, project_id)
        board = get_object_or_404(ProjectBoard.objects.select_for_update(), project=context["project"], pk=board_id)
        self.check_edit(board, context)
        serializer = ProjectBoardSerializer(board, data=request.data, partial=True, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)


class BoardTemplateEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        self.get_context(request, slug, project_id)
        templates = [{"id": key, **value} for key, value in BOARD_TEMPLATES.items()]
        templates.sort(key=lambda item: item["id"] != "kanban")
        return Response(templates)


class BoardCardEndpoint(ProjectPlanningEndpoint):
    def board_context(self, request, slug, project_id, board_id, lock=False):
        context = self.get_context(request, slug, project_id)
        query = ProjectBoard.objects.select_for_update() if lock else ProjectBoard.objects
        context["board"] = get_object_or_404(query, pk=board_id, project=context["project"])
        return context

    def get(self, request, slug, project_id, board_id):
        context = self.board_context(request, slug, project_id, board_id)
        filters = PlanningFilters(data=request.query_params)
        filters.is_valid(raise_exception=True)
        query = ProjectBoardCard.objects.filter(board=context["board"], project=context["project"]).select_related(
            "issue__state", "issue__project"
        )
        if filters.validated_data["search"]:
            query = query.filter(title__icontains=filters.validated_data["search"])
        return page_response(query, ProjectBoardCardSerializer, context, filters.validated_data)

    @transaction.atomic
    def post(self, request, slug, project_id, board_id):
        context = self.board_context(request, slug, project_id, board_id, lock=True)
        if context["board"].is_archived:
            raise serializers.ValidationError({"detail": "Restore this board before adding cards."})
        serializer = ProjectBoardCardSerializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], board=context["board"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BoardCardDetailEndpoint(BoardCardEndpoint):
    http_method_names = ["patch", "options"]

    @transaction.atomic
    def patch(self, request, slug, project_id, board_id, pk):
        context = self.board_context(request, slug, project_id, board_id, lock=True)
        card = get_object_or_404(
            ProjectBoardCard.objects.select_for_update(), pk=pk, board=context["board"], project=context["project"]
        )
        self.check_edit(card, context)
        if context["board"].is_archived:
            raise serializers.ValidationError({"detail": "Restore this board before changing cards."})
        serializer = ProjectBoardCardSerializer(card, data=request.data, partial=True, context=context)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)


class BoardCardConvertEndpoint(BoardCardEndpoint):
    @transaction.atomic
    def post(self, request, slug, project_id, board_id, pk):
        context = self.board_context(request, slug, project_id, board_id, lock=True)
        card = get_object_or_404(
            ProjectBoardCard.objects.select_for_update(), pk=pk, board=context["board"], project=context["project"]
        )
        self.check_edit(card, context)
        if card.issue_id:
            if not Issue.issue_objects.filter(pk=card.issue_id).exists():
                raise serializers.ValidationError({"detail": "Restore the linked work item before using it again."})
            return Response(ProjectBoardCardSerializer(card, context=context).data)
        if card.is_archived or context["board"].is_archived:
            raise serializers.ValidationError({"detail": "Restore this board and card before creating work."})
        issue = Issue(
            project=context["project"],
            name=card.title,
            description_html=f"<p>{escape(card.description).replace(chr(10), '<br>')}</p>",
            created_by=request.user,
        )
        issue.save(disable_auto_set_user=True)
        card.issue = issue
        card.updated_by = request.user
        card.save(disable_auto_set_user=True)
        return Response(ProjectBoardCardSerializer(card, context=context).data, status=status.HTTP_201_CREATED)
