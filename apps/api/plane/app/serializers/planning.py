from rest_framework import serializers

from plane.db.models import Issue, ProjectGoal, ProjectIdea


class PlanningWorkItemSerializer(serializers.ModelSerializer):
    identifier = serializers.SerializerMethodField()
    completed = serializers.SerializerMethodField()

    class Meta:
        model = Issue
        fields = ("id", "name", "identifier", "completed")

    def get_identifier(self, obj):
        return f"{obj.project.identifier}-{obj.sequence_id}"

    def get_completed(self, obj):
        return bool(obj.state and obj.state.group == "completed")


class PlanningSerializer(serializers.ModelSerializer):
    can_edit = serializers.SerializerMethodField()

    def get_can_edit(self, obj):
        return self.context["membership"].role >= 20 or obj.created_by_id == self.context["request"].user.id

    def create(self, validated_data):
        instance = self.Meta.model(**validated_data)
        instance.save(disable_auto_set_user=True)
        return instance

    def update(self, instance, validated_data):
        for key, value in validated_data.items():
            setattr(instance, key, value)
        instance.save(disable_auto_set_user=True)
        return instance


class ProjectGoalSerializer(PlanningSerializer):
    issue_ids = serializers.ListField(child=serializers.UUIDField(), max_length=200, write_only=True, required=False)
    work_items = serializers.SerializerMethodField()

    class Meta:
        model = ProjectGoal
        fields = (
            "id",
            "title",
            "description",
            "status",
            "target_date",
            "issue_ids",
            "work_items",
            "can_edit",
            "created_by_id",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_by_id", "created_at", "updated_at")

    def validate_issue_ids(self, value):
        ids = set(value)
        if Issue.issue_objects.filter(project=self.context["project"], pk__in=ids).count() != len(ids):
            raise serializers.ValidationError("Choose active work items from this project.")
        return list(ids)

    def get_work_items(self, obj):
        items = getattr(obj, "visible_issues", None)
        if items is None:
            items = Issue.issue_objects.filter(planning_goals=obj, project=obj.project).select_related(
                "state", "project"
            )
        return PlanningWorkItemSerializer(items, many=True).data

    def create(self, validated_data):
        issues = validated_data.pop("issue_ids", [])
        instance = super().create(validated_data)
        instance.issues.set(issues)
        return instance

    def update(self, instance, validated_data):
        issues = validated_data.pop("issue_ids", None)
        instance = super().update(instance, validated_data)
        if issues is not None:
            instance.issues.set(issues)
        return instance


class ProjectIdeaSerializer(PlanningSerializer):
    goal_id = serializers.UUIDField(required=False, allow_null=True)
    work_item = serializers.SerializerMethodField()

    class Meta:
        model = ProjectIdea
        fields = (
            "id",
            "title",
            "description",
            "status",
            "goal_id",
            "work_item",
            "can_edit",
            "created_by_id",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_by_id", "created_at", "updated_at")

    def validate_goal_id(self, value):
        if value and not ProjectGoal.objects.filter(pk=value, project=self.context["project"]).exists():
            raise serializers.ValidationError("Choose a goal from this project.")
        return value

    def get_work_item(self, obj):
        if not obj.issue or obj.issue.deleted_at or obj.issue.archived_at or obj.issue.is_draft:
            return None
        return PlanningWorkItemSerializer(obj.issue).data
