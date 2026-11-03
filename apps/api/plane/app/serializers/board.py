import copy
import math

from rest_framework import serializers

from plane.app.serializers.planning import PlanningSerializer, PlanningWorkItemSerializer
from plane.db.models import Issue, ProjectBoard, ProjectBoardCard


def select_field(key, name, options):
    return {"id": key, "name": name, "type": "select", "options": options}


BOARD_TEMPLATES = {
    "lean_canvas": {
        "name": "Lean canvas",
        "description": "Test the problem, proposed solution and business assumptions.",
        "fields": [
            select_field(
                "section",
                "Section",
                [
                    "Problem",
                    "Customer segments",
                    "Unique value proposition",
                    "Solution",
                    "Channels",
                    "Revenue streams",
                    "Cost structure",
                    "Key metrics",
                    "Unfair advantage",
                ],
            ),
            {"id": "validated", "name": "Validated", "type": "checkbox"},
        ],
    },
    "kanban": {
        "name": "Task board",
        "description": "Review cards by status, priority and due date.",
        "fields": [
            select_field("status", "Status", ["Inbox", "In progress", "Done"]),
            select_field("priority", "Priority", ["Low", "Medium", "High"]),
            {"id": "due_date", "name": "Due date", "type": "date"},
        ],
    },
    "retrospective": {
        "name": "Retrospective",
        "description": "Capture observations and turn the next improvement into a work item.",
        "fields": [
            select_field("category", "Category", ["What worked", "What was difficult", "Try next"]),
            {"id": "owner", "name": "Owner", "type": "text"},
            {"id": "review_date", "name": "Review date", "type": "date"},
        ],
    },
    "risk": {
        "name": "Risk register",
        "description": "Assess risks and link mitigation work to delivery.",
        "fields": [
            select_field("status", "Status", ["Identified", "Mitigating", "Closed"]),
            select_field("likelihood", "Likelihood", ["Low", "Medium", "High"]),
            select_field("impact", "Impact", ["Low", "Medium", "High"]),
            {"id": "owner", "name": "Owner", "type": "text"},
            {"id": "review_date", "name": "Review date", "type": "date"},
        ],
    },
    "swot": {
        "name": "SWOT analysis",
        "description": "Review strengths, weaknesses, opportunities and threats together.",
        "fields": [select_field("quadrant", "Quadrant", ["Strengths", "Weaknesses", "Opportunities", "Threats"])],
    },
    "business_model": {
        "name": "Business model canvas",
        "description": "Organize the assumptions behind your product or service.",
        "fields": [
            select_field(
                "section",
                "Section",
                [
                    "Customer segments",
                    "Value proposition",
                    "Channels",
                    "Customer relationships",
                    "Revenue streams",
                    "Key activities",
                    "Key resources",
                    "Key partners",
                    "Cost structure",
                ],
            ),
            {"id": "validated", "name": "Validated", "type": "checkbox"},
        ],
    },
    "meeting": {
        "name": "Meeting board",
        "description": "Track agenda topics, decisions and action items.",
        "fields": [
            select_field("category", "Category", ["Agenda", "Decision", "Action item", "Open question"]),
            {"id": "owner", "name": "Owner", "type": "text"},
            {"id": "due_date", "name": "Due date", "type": "date"},
        ],
    },
}


class BoardFieldSerializer(serializers.Serializer):
    id = serializers.RegexField(r"^[a-z][a-z0-9_]{0,39}$")
    name = serializers.CharField(max_length=80)
    type = serializers.ChoiceField(choices=("text", "number", "date", "select", "checkbox"))
    options = serializers.ListField(child=serializers.CharField(max_length=80), max_length=30, required=False)

    def validate(self, attrs):
        if attrs["type"] == "select":
            options = attrs.get("options", [])
            if not options or len(options) != len(set(options)):
                raise serializers.ValidationError("Select fields need 1–30 unique options.")
        elif attrs.get("options"):
            raise serializers.ValidationError("Only select fields can have options.")
        return attrs


class ProjectBoardSerializer(PlanningSerializer):
    template_id = serializers.ChoiceField(choices=tuple(BOARD_TEMPLATES), write_only=True, required=False)
    fields = BoardFieldSerializer(many=True, max_length=20, required=False)

    class Meta:
        model = ProjectBoard
        fields = (
            "id",
            "name",
            "description",
            "fields",
            "template",
            "template_id",
            "is_archived",
            "can_edit",
            "created_at",
        )
        read_only_fields = ("id", "template", "created_at")

    def validate(self, attrs):
        if self.instance and "template_id" in attrs:
            raise serializers.ValidationError({"template_id": "Templates apply when creating a board."})
        fields = attrs.get("fields")
        if fields is not None:
            lookup = {field["id"]: field for field in fields}
            if len(lookup) != len(fields):
                raise serializers.ValidationError({"fields": "Field identifiers must be unique."})
            if self.instance:
                for old in self.instance.fields:
                    new = lookup.get(old["id"])
                    if (
                        not new
                        or new["type"] != old["type"]
                        or not set(old.get("options", [])).issubset(new.get("options", []))
                    ):
                        raise serializers.ValidationError(
                            {
                                "fields": (
                                    "Keep existing fields, types and options to preserve card data. "
                                    "You can add fields/options or rename a field."
                                )
                            }
                        )
        return attrs

    def create(self, validated_data):
        template_id = validated_data.pop("template_id", "kanban")
        validated_data.setdefault("fields", copy.deepcopy(BOARD_TEMPLATES[template_id]["fields"]))
        validated_data["template"] = template_id
        return super().create(validated_data)


class ProjectBoardCardSerializer(PlanningSerializer):
    properties = serializers.JSONField(required=False)
    issue_id = serializers.UUIDField(allow_null=True, required=False)
    work_item = serializers.SerializerMethodField()

    class Meta:
        model = ProjectBoardCard
        fields = (
            "id",
            "title",
            "description",
            "properties",
            "issue_id",
            "work_item",
            "is_archived",
            "can_edit",
            "created_at",
        )
        read_only_fields = ("id", "created_at")

    def validate_issue_id(self, value):
        if value and not Issue.issue_objects.filter(pk=value, project=self.context["project"]).exists():
            raise serializers.ValidationError("Choose an active work item in this project.")
        return value

    def validate_properties(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Properties must be an object.")
        fields = {field["id"]: field for field in self.context["board"].fields}
        if set(value) - set(fields):
            raise serializers.ValidationError("One or more fields do not belong to this board.")
        self.context["property_keys"] = set(value)
        cleaned = {}
        for key, item in value.items():
            if item is None or item == "":
                continue
            field = fields[key]
            kind = field["type"]
            valid = False
            if kind == "text":
                valid = isinstance(item, str) and len(item) <= 2000
            elif kind == "number":
                valid = (
                    isinstance(item, (int, float))
                    and not isinstance(item, bool)
                    and math.isfinite(item)
                    and abs(item) <= 1e12
                )
            elif kind == "date":
                item = serializers.DateField().run_validation(item).isoformat()
                valid = True
            elif kind == "select":
                valid = isinstance(item, str) and item in field["options"]
            elif kind == "checkbox":
                valid = isinstance(item, bool)
            if not valid:
                raise serializers.ValidationError(f"Choose a valid {kind} value for {field['name']}.")
            cleaned[key] = item
        return cleaned

    def update(self, instance, validated_data):
        properties = validated_data.pop("properties", None)
        if properties is not None:
            merged = dict(instance.properties)
            for key in self.context.get("property_keys", ()):
                merged.pop(key, None)
            merged.update(properties)
            validated_data["properties"] = merged
        return super().update(instance, validated_data)

    def get_work_item(self, obj):
        if not obj.issue or obj.issue.deleted_at or obj.issue.archived_at or obj.issue.is_draft:
            return None
        return PlanningWorkItemSerializer(obj.issue).data
