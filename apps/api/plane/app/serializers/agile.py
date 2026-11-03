from decimal import Decimal, InvalidOperation

from django.utils import timezone
from rest_framework import serializers

from plane.db.models import Cycle, Issue, ProjectMember, State
from plane.utils.content_validator import validate_html_content


def agile_project_ids(project, user):
    return ProjectMember.objects.filter(
        workspace=project.workspace, member=user, is_active=True, role__gte=15, project__archived_at__isnull=True
    ).values_list("project_id", flat=True)


KINDS = ("story", "task", "issue", "epic")
SEVERITIES = ("wishlist", "minor", "normal", "important", "critical")
PRIORITY_LEVELS = ("urgent", "high", "medium", "low", "none")


class NamedOption(serializers.Serializer):
    id = serializers.RegexField(r"^[a-z][a-z0-9_]{0,39}$")
    name = serializers.CharField(max_length=80)


class PriorityOption(NamedOption):
    level = serializers.ChoiceField(choices=PRIORITY_LEVELS)


class CustomField(NamedOption):
    type = serializers.ChoiceField(
        choices=("text", "multiline", "richtext", "date", "url", "number", "checkbox", "select")
    )
    options = serializers.ListField(child=serializers.CharField(max_length=80), max_length=30, required=False)

    def validate(self, attrs):
        options = attrs.get("options", [])
        if attrs["type"] == "select" and (not options or len(options) != len(set(options))):
            raise serializers.ValidationError("A choice property needs 1–30 different options.")
        if attrs["type"] != "select" and options:
            raise serializers.ValidationError("Only choice properties have options.")
        return attrs


class AgileConfigurationInput(serializers.Serializer):
    version = serializers.IntegerField(min_value=0)
    lanes = NamedOption(many=True, max_length=30)
    estimation_roles = NamedOption(many=True, max_length=20)
    custom_fields = CustomField(many=True, max_length=30)
    wip_limits = serializers.DictField(child=serializers.IntegerField(min_value=1, max_value=10000))
    severities = NamedOption(many=True, max_length=30, required=False)
    priorities = PriorityOption(many=True, max_length=30, required=False)
    issue_types = NamedOption(many=True, max_length=30, required=False)
    workflows = serializers.DictField(
        child=serializers.ListField(child=serializers.UUIDField(), max_length=100), required=False
    )
    roles = serializers.ListField(child=serializers.DictField(), max_length=30, required=False)

    def validate_roles(self, values):
        from plane.app.permissions.agile_policy import CAPABILITIES

        seen = set()
        role_ids = set()
        allowed = set(
            map(
                str,
                ProjectMember.objects.filter(project=self.context["project"], role=15, is_active=True).values_list(
                    "member_id", flat=True
                ),
            )
        )
        result = []
        for role in values:
            option = NamedOption(data=role)
            option.is_valid(raise_exception=True)
            permissions, members = role.get("permissions", []), role.get("members", [])
            if not isinstance(permissions, list) or not all(
                isinstance(value, str) and value in CAPABILITIES for value in permissions
            ):
                raise serializers.ValidationError("Choose supported role permissions.")
            if "view_work" not in permissions:
                raise serializers.ValidationError(
                    "Project members retain viewing access. Remove project membership to revoke access."
                )
            if not isinstance(members, list) or not all(
                isinstance(value, str) and value in allowed and value not in seen for value in members
            ):
                raise serializers.ValidationError(
                    "Assign each active project member to at most one role. Administrators retain full access."
                )
            if option.validated_data["id"] in role_ids or len(set(members)) != len(members):
                raise serializers.ValidationError("Role identifiers and assignments must be different.")
            seen.update(members)
            role_ids.add(option.validated_data["id"])
            result.append({**option.validated_data, "permissions": sorted(set(permissions)), "members": members})
        return result

    def validate(self, attrs):
        for key in ("lanes", "estimation_roles", "custom_fields"):
            values = attrs[key]
            if len({value["id"] for value in values}) != len(values):
                raise serializers.ValidationError({key: "Identifiers must be different."})
            old = {value["id"]: value for value in getattr(self.context["config"], key)}
            new = {value["id"]: value for value in values}
            for field_id, field in old.items():
                replacement = new.get(field_id)
                if (
                    not replacement
                    or replacement.get("type") != field.get("type")
                    or not set(field.get("options", [])).issubset(replacement.get("options", []))
                ):
                    raise serializers.ValidationError(
                        {key: "Keep existing identifiers, types and options to preserve data."}
                    )
        states = set(
            str(pk) for pk in State.objects.filter(project=self.context["project"]).values_list("id", flat=True)
        )
        for vocabulary in ("severities", "priorities", "issue_types"):
            if vocabulary not in attrs:
                continue
            values = attrs[vocabulary]
            ids = [value["id"] for value in values]
            if len(ids) != len(set(ids)):
                raise serializers.ValidationError({vocabulary: "Identifiers must be different."})
            old_ids = {value["id"] for value in getattr(self.context["config"], vocabulary, [])}
            if not old_ids.issubset(ids):
                raise serializers.ValidationError({vocabulary: "Keep existing identifiers."})
        if "workflows" in attrs:
            for kind, ids in attrs["workflows"].items():
                if kind not in KINDS or not ids or not set(map(str, ids)).issubset(states):
                    raise serializers.ValidationError({"workflows": "Choose project states for each classification."})
            attrs["workflows"] = {kind: list(map(str, ids)) for kind, ids in attrs["workflows"].items()}
        lanes = {lane["id"] for lane in attrs["lanes"]} | {"_unassigned"}
        for key in attrs["wip_limits"]:
            parts = key.split(":")
            if not (len(parts) == 1 and parts[0] in states) and not (
                len(parts) == 2 and parts[0] in lanes and parts[1] in states
            ):
                raise serializers.ValidationError(
                    {"wip_limits": "Choose configured swimlanes and states in this project."}
                )
        return attrs


def validate_attributes(values, config):
    fields = {field["id"]: field for field in config.custom_fields}
    if not set(values).issubset(fields):
        raise serializers.ValidationError("Choose configured custom properties.")
    result = {}
    for key, value in values.items():
        field = fields[key]
        if value is None:
            result[key] = None
            continue
        kind = field["type"]
        if kind == "checkbox":
            if not isinstance(value, bool):
                raise serializers.ValidationError(f"{field['name']} must be a checkbox value.")
        elif kind == "number":
            try:
                number = Decimal(str(value))
                if isinstance(value, bool) or not number.is_finite() or abs(number) > Decimal("1e12"):
                    raise InvalidOperation
                value = format(number, "f")
                if len(value) > 40:
                    raise InvalidOperation
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError(f"{field['name']} needs a finite number up to 1 trillion.")
        elif kind == "date":
            value = serializers.DateField().to_internal_value(value).isoformat()
        elif kind == "url":
            value = serializers.URLField(max_length=2000, allow_blank=True).run_validation(value)
        elif kind == "richtext":
            if not isinstance(value, str) or len(value) > 50000:
                raise serializers.ValidationError(f"{field['name']} needs at most 50,000 characters.")
            valid, error, value = validate_html_content(value)
            if not valid:
                raise serializers.ValidationError(error)
        elif not isinstance(value, str) or len(value) > (10000 if kind == "multiline" else 1000):
            raise serializers.ValidationError(f"{field['name']} needs a shorter text value.")
        elif kind == "select" and value not in field["options"]:
            raise serializers.ValidationError(f"Choose a configured value for {field['name']}.")
        result[key] = value
    return result


class AgileItemInput(serializers.Serializer):
    version = serializers.IntegerField(min_value=0)
    kind = serializers.ChoiceField(choices=KINDS, required=False)
    issue_type = serializers.CharField(max_length=40, allow_blank=True, required=False)
    severity = serializers.CharField(max_length=40, required=False)
    priority = serializers.CharField(max_length=40, allow_blank=True, required=False)
    blocked_note = serializers.CharField(max_length=5000, allow_blank=True, required=False)
    client_requirement = serializers.BooleanField(required=False)
    team_requirement = serializers.BooleanField(required=False)
    is_iocaine = serializers.BooleanField(required=False)
    lane = serializers.CharField(max_length=40, allow_blank=True, required=False)
    role_points = serializers.DictField(allow_empty=True, required=False)
    attributes = serializers.DictField(allow_empty=True, required=False)
    epic_ids = serializers.ListField(child=serializers.UUIDField(), max_length=50, required=False)

    def validate_severity(self, value):
        if value not in set(SEVERITIES) | {option["id"] for option in self.context["config"].severities}:
            raise serializers.ValidationError("Choose a configured severity.")
        return value

    def validate_priority(self, value):
        if value and value not in {option["id"] for option in self.context["config"].priorities}:
            raise serializers.ValidationError("Choose a configured priority.")
        return value

    def validate_issue_type(self, value):
        if value and value not in {option["id"] for option in self.context["config"].issue_types}:
            raise serializers.ValidationError("Choose a configured issue type.")
        return value

    def validate_lane(self, value):
        if value and value not in {lane["id"] for lane in self.context["config"].lanes}:
            raise serializers.ValidationError("Choose a configured swimlane.")
        return value

    def validate_role_points(self, values):
        roles = {role["id"] for role in self.context["config"].estimation_roles}
        if not set(values).issubset(roles):
            raise serializers.ValidationError("Choose configured estimation disciplines.")
        result = {}
        for key, value in values.items():
            if value is None:
                result[key] = None
                continue
            try:
                number = Decimal(str(value))
                if (
                    isinstance(value, bool)
                    or not number.is_finite()
                    or number < 0
                    or number > 10000
                    or number.as_tuple().exponent < -2
                ):
                    raise InvalidOperation
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError(
                    "Estimates need 0–10,000 points with up to two decimal places, or null for unknown."
                )
            result[key] = format(number, "f")
        return result

    def validate_attributes(self, values):
        return validate_attributes(values, self.context["config"])

    def validate_epic_ids(self, values):
        ids = set(values)
        eligible = Issue.issue_objects.filter(
            project_id__in=agile_project_ids(self.context["project"], self.context["request"].user),
            agile_details__kind="epic",
            agile_details__deleted_at__isnull=True,
            pk__in=ids,
        ).exclude(pk=self.context["issue"].pk)
        if eligible.count() != len(ids):
            raise serializers.ValidationError("Choose active epics in workspace projects you belong to.")
        return list(ids)

    def validate(self, attrs):
        current = self.context.get("meta")
        kind = attrs.get("kind", current.kind if current else "task" if self.context["issue"].parent_id else "story")
        if kind == "epic":
            if attrs.get("epic_ids") or ("epic_ids" not in attrs and current and current.epics.exists()):
                raise serializers.ValidationError("An epic cannot be linked beneath another epic.")
        elif (
            current
            and current.kind == "epic"
            and current.issue.agile_epic_children.filter(deleted_at__isnull=True).exists()
        ):
            raise serializers.ValidationError("Unlink the epic's work items before changing its classification.")
        return attrs


class AgileFilters(serializers.Serializer):
    issue_type = serializers.CharField(max_length=40, allow_blank=True, default="")
    order = serializers.ChoiceField(choices=("backlog", "sprint", "kanban"), default="backlog")
    page = serializers.IntegerField(min_value=1, default=1)
    search = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    kind = serializers.ChoiceField(choices=("", *KINDS), default="")
    cycle = serializers.CharField(max_length=40, allow_blank=True, default="")
    lane = serializers.CharField(max_length=40, allow_blank=True, default="")
    severity = serializers.CharField(max_length=40, allow_blank=True, default="")
    priority = serializers.CharField(max_length=40, allow_blank=True, default="")
    blocked = serializers.BooleanField(required=False)
    state = serializers.UUIDField(required=False)
    export = serializers.ChoiceField(choices=("", "csv"), default="")


class AgileBulkCreate(serializers.Serializer):
    names = serializers.ListField(child=serializers.CharField(max_length=255), min_length=1, max_length=50)
    kind = serializers.ChoiceField(choices=KINDS, default="story")
    parent_id = serializers.UUIDField(required=False, allow_null=True)


class AgileAssignment(serializers.Serializer):
    issue_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1, max_length=100)
    cycle_id = serializers.UUIDField(allow_null=True)
    include_children = serializers.BooleanField(default=True)

    def validate_cycle_id(self, value):
        if value:
            cycle = Cycle.objects.filter(pk=value, project=self.context["project"], archived_at__isnull=True).first()
            if not cycle:
                raise serializers.ValidationError("Choose an active cycle in this project.")
            if cycle.end_date and cycle.end_date < timezone.now():
                raise serializers.ValidationError("This cycle has ended. Choose an unfinished cycle.")
        return value
