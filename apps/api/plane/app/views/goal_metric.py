from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response

from plane.app.serializers.goal_metric import GoalMetricSerializer
from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db.models import ProjectGoal, ProjectGoalMetric


class GoalMetricEndpoint(ProjectPlanningEndpoint):
    def goal_context(self, request, slug, project_id, goal_id, write=False):
        context = self.get_context(request, slug, project_id)
        query = ProjectGoal.objects.select_for_update() if write else ProjectGoal.objects
        context["goal"] = get_object_or_404(query, pk=goal_id, project=context["project"])
        if write:
            self.check_edit(context["goal"], context)
            if context["goal"].status == ProjectGoal.Status.ARCHIVED:
                raise serializers.ValidationError({"detail": "Restore the goal before changing its key results."})
        return context

    def get(self, request, slug, project_id, goal_id):
        context = self.goal_context(request, slug, project_id, goal_id)
        metrics = ProjectGoalMetric.objects.filter(goal=context["goal"], project=context["project"])
        return Response(GoalMetricSerializer(metrics, many=True).data)

    @transaction.atomic
    def post(self, request, slug, project_id, goal_id):
        context = self.goal_context(request, slug, project_id, goal_id, write=True)
        if ProjectGoalMetric.objects.filter(goal=context["goal"]).count() >= 20:
            raise serializers.ValidationError({"detail": "A goal can have up to 20 key results."})
        serializer = GoalMetricSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(project=context["project"], goal=context["goal"], created_by=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class GoalMetricDetailEndpoint(GoalMetricEndpoint):
    http_method_names = ["patch", "delete", "options"]

    @transaction.atomic
    def patch(self, request, slug, project_id, goal_id, pk):
        context = self.goal_context(request, slug, project_id, goal_id, write=True)
        metric = get_object_or_404(
            ProjectGoalMetric.objects.select_for_update(), pk=pk, goal=context["goal"], project=context["project"]
        )
        serializer = GoalMetricSerializer(metric, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)

    @transaction.atomic
    def delete(self, request, slug, project_id, goal_id, pk):
        context = self.goal_context(request, slug, project_id, goal_id, write=True)
        metric = get_object_or_404(ProjectGoalMetric, pk=pk, goal=context["goal"], project=context["project"])
        metric.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
