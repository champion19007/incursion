import hashlib
import json
from decimal import Decimal, InvalidOperation

from django.db import connection, transaction
from django.utils.html import escape
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from plane.app.serializers.agile import AgileConfigurationInput, AgileItemInput
from plane.app.views.agile import configuration, item_data, item_query
from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db.models import (
    AgileWorkItem,
    Cycle,
    CycleIssue,
    Issue,
    IssueAssignee,
    IssueComment,
    IssueLabel,
    Label,
    Page,
    Project,
    ProjectMember,
    ProjectPage,
    State,
)
from plane.utils.content_validator import validate_html_content
from plane.utils.uuid import convert_uuid_to_integer


def key(value):
    return "i_" + hashlib.sha256(str(value).encode()).hexdigest()[:24]


def html(value):
    value = serializers.CharField(max_length=100000, allow_blank=True).run_validation(value or "")
    valid, error, clean = validate_html_content(value)
    if not valid:
        raise serializers.ValidationError(error)
    return clean or "<p></p>"


def text_html(value):
    return "<p>" + escape(value or "").replace("\n", "<br>") + "</p>"


NATIVE_PRIORITIES = ("urgent", "high", "medium", "low", "none")
PRIORITY_NAMES = {
    "none": "none",
    "low": "low",
    "minor": "low",
    "normal": "medium",
    "medium": "medium",
    "high": "high",
    "important": "high",
    "urgent": "urgent",
    "critical": "urgent",
    "blocker": "urgent",
}


def taiga_priorities(rows):
    """Map Taiga's ordered priority vocabulary onto native levels: by name first, then by rank."""
    ordered = sorted(rows, key=lambda row: row.get("order", 0))
    ranks = ("low", "medium", "high", "urgent")
    result = []
    for index, row in enumerate(ordered):
        level = PRIORITY_NAMES.get(str(row["name"]).strip().lower())
        if level is None:
            level = ranks[round(index * (len(ranks) - 1) / (len(ordered) - 1))] if len(ordered) > 1 else "medium"
        result.append({"id": key(row["name"]), "name": row["name"], "level": level})
    return result


def taiga_pack(source):
    config = {
        "lanes": [],
        "estimation_roles": [],
        "custom_fields": [],
        "wip_limits": {},
        "severities": [],
        "priorities": taiga_priorities(source.get("priorities", [])),
        "issue_types": [],
        "workflows": {},
    }
    priorities = {option["name"]: option for option in config["priorities"]}
    states, items, warnings = (
        [],
        [],
        [
            "Attachment files, historical actors, memberships, credentials and provider settings are not imported.",
            "Descriptions and wiki content from Taiga retain their Markdown as text. "
            "Native references are assigned in this project.",
        ],
    )
    state_keys = {}
    for kind, collection in (
        ("story", "us_statuses"),
        ("task", "task_statuses"),
        ("issue", "issue_statuses"),
        ("epic", "epic_statuses"),
    ):
        for row in source.get(collection, []):
            state_key = key(f"{kind}:{row['name']}")
            state_keys[kind, row["name"]] = state_key
            states.append(
                {
                    "key": state_key,
                    "name": f"{kind.title()} · {row['name']}",
                    "group": "completed"
                    if row.get("is_closed")
                    else "started"
                    if row.get("is_in_progress")
                    else "unstarted",
                    "color": row.get("color", "#8892a4"),
                    "kind": kind,
                }
            )
    for collection in ("lanes", "estimation_roles", "severities", "issue_types"):
        original = {
            "lanes": "swimlanes",
            "estimation_roles": "roles",
            "severities": "severities",
            "issue_types": "issue_types",
        }[collection]
        config[collection] = [
            {"id": key(row["name"]), "name": row["name"]}
            for row in source.get(original, [])
            if collection != "estimation_roles" or row.get("computable", True)
        ]
    fields_by_kind = {}
    for kind, collection in (
        ("story", "userstorycustomattributes"),
        ("task", "taskcustomattributes"),
        ("issue", "issuecustomattributes"),
        ("epic", "epiccustomattributes"),
    ):
        fields_by_kind[kind] = {}
        for field in source.get(collection, []):
            field_id = key(f"{kind}:{field['name']}")
            kind_type = "select" if field["type"] == "dropdown" else field["type"]
            option = {"id": field_id, "name": f"{kind.title()} · {field['name']}", "type": kind_type}
            if kind_type == "select":
                choices = field.get("extra", "")
                option["options"] = choices.splitlines() if isinstance(choices, str) else choices
            config["custom_fields"].append(option)
            fields_by_kind[kind][field["name"]] = field_id
    for kind, collection in (("story", "user_stories"), ("task", "tasks"), ("issue", "issues"), ("epic", "epics")):
        for row in source.get(collection, []):
            points = {}
            for estimate in row.get("role_points", []):
                role_id = key(estimate["role"])
                if role_id not in {role["id"] for role in config["estimation_roles"]}:
                    continue
                try:
                    number = Decimal(str(estimate.get("points")))
                    points[role_id] = str(number) if number.is_finite() else None
                except InvalidOperation:
                    points[role_id] = None
            comments = [
                {"html": text_html(event.get("comment")), "author": event.get("user", "Imported member")}
                for event in row.get("history", [])
                if event.get("comment")
            ]
            mapped = priorities.get(row.get("priority"))
            priority = mapped["level"] if mapped else str(row.get("priority", "none")).lower()
            if priority not in NATIVE_PRIORITIES:
                warnings.append(
                    f"Priority '{priority}' on {kind} #{row['ref']} retained in the description; "
                    "native priority defaults to None."
                )
            attributes = {
                fields_by_kind[kind][name]: value
                for name, value in (row.get("custom_attributes_values") or {}).items()
                if name in fields_by_kind[kind]
            }
            items.append(
                {
                    "key": f"{kind}:{row['ref']}",
                    "kind": kind,
                    "name": row["subject"],
                    "issue_type": key(row["type"]) if kind == "issue" and row.get("type") else "",
                    "description_html": text_html(
                        row.get("description", "")
                        + (f"\nImported priority: {priority}" if priority not in NATIVE_PRIORITIES else "")
                    ),
                    "state_key": state_keys.get((kind, row.get("status"))),
                    "parent_key": f"story:{row['user_story']}" if kind == "task" and row.get("user_story") else None,
                    "cycle_key": row.get("milestone"),
                    "lane": key(row["swimlane"]) if row.get("swimlane") else "",
                    "role_points": points,
                    "attributes": attributes,
                    "severity": key(row["severity"]) if row.get("severity") else "normal",
                    "priority": priority if priority in NATIVE_PRIORITIES else "none",
                    "agile_priority": mapped["id"] if mapped else "",
                    "blocked_note": row.get("blocked_note", "") if row.get("is_blocked") else "",
                    "client_requirement": row.get("client_requirement", False),
                    "team_requirement": row.get("team_requirement", False),
                    "is_iocaine": row.get("is_iocaine", False),
                    "target_date": (row.get("due_date") or "")[:10] or None,
                    "tags": [tag[0] if isinstance(tag, list) else tag for tag in row.get("tags", [])],
                    "assignees": row.get("assigned_users") or ([row["assigned_to"]] if row.get("assigned_to") else []),
                    "epic_keys": [],
                    "comments": comments,
                    "backlog_order": row.get("backlog_order"),
                    "sprint_order": row.get("sprint_order", row.get("taskboard_order")),
                    "kanban_order": row.get("kanban_order"),
                }
            )
    by_key = {row["key"]: row for row in items}
    for epic in source.get("epics", []):
        for link in epic.get("related_user_stories", []):
            story = by_key.get(f"story:{link['user_story']}")
            if story and not link.get("source_project_slug"):
                story["epic_keys"].append(f"epic:{epic['ref']}")
            else:
                warnings.append("A cross-project epic link needs to be linked manually after import.")
    return {
        "format": "qwertyqas-planning-v1",
        "source": f"taiga:{source.get('slug', source.get('name', 'project'))}",
        "config": config,
        "workflow_keys": {
            kind: [row["key"] for row in states if row.get("kind") == kind]
            for kind in ("story", "task", "issue", "epic")
            if any(row.get("kind") == kind for row in states)
        },
        "states": states,
        "items": items,
        "cycles": [
            {
                "key": row["name"],
                "name": row["name"],
                "start_date": row.get("estimated_start"),
                "end_date": row.get("estimated_finish"),
            }
            for row in source.get("milestones", [])
        ],
        "pages": [
            {"name": row["slug"], "slug": row["slug"], "html": text_html(row.get("content", ""))}
            for row in source.get("wiki_pages", [])
        ],
        "warnings": list(dict.fromkeys(warnings)),
    }


class PackState(serializers.Serializer):
    key = serializers.CharField(max_length=100)
    name = serializers.CharField(max_length=80)
    group = serializers.ChoiceField(choices=("backlog", "unstarted", "started", "completed", "cancelled"))
    color = serializers.RegexField(r"^#[a-fA-F0-9]{6}$", default="#8892a4")
    kind = serializers.ChoiceField(choices=("story", "task", "issue", "epic"), required=False)


class PackItem(serializers.Serializer):
    key = serializers.CharField(max_length=150)
    name = serializers.CharField(max_length=255)
    kind = serializers.ChoiceField(choices=("story", "task", "issue", "epic"))
    issue_type = serializers.CharField(max_length=40, allow_blank=True, default="")
    description_html = serializers.CharField(max_length=100000, allow_blank=True, default="")
    state_key = serializers.CharField(max_length=100, allow_null=True, required=False)
    parent_key = serializers.CharField(max_length=150, allow_null=True, required=False)
    cycle_key = serializers.CharField(max_length=255, allow_null=True, required=False)
    lane = serializers.CharField(max_length=40, allow_blank=True, default="")
    role_points = serializers.DictField(default=dict)
    attributes = serializers.DictField(default=dict)
    severity = serializers.CharField(max_length=40, default="normal")
    priority = serializers.ChoiceField(choices=NATIVE_PRIORITIES, default="none")
    agile_priority = serializers.CharField(max_length=40, allow_blank=True, default="")
    blocked_note = serializers.CharField(max_length=5000, allow_blank=True, default="")
    client_requirement = serializers.BooleanField(default=False)
    team_requirement = serializers.BooleanField(default=False)
    is_iocaine = serializers.BooleanField(default=False)
    target_date = serializers.DateField(allow_null=True, default=None)
    epic_keys = serializers.ListField(child=serializers.CharField(max_length=150), max_length=50, default=list)
    tags = serializers.ListField(child=serializers.CharField(max_length=255), max_length=50, default=list)
    assignees = serializers.ListField(child=serializers.EmailField(), max_length=50, default=list)
    comments = serializers.ListField(child=serializers.DictField(), max_length=1000, default=list)
    backlog_order = serializers.FloatField(allow_null=True, required=False)
    sprint_order = serializers.FloatField(allow_null=True, required=False)
    kanban_order = serializers.FloatField(allow_null=True, required=False)


class PackCycle(serializers.Serializer):
    key = serializers.CharField(max_length=255)
    name = serializers.CharField(max_length=255)
    start_date = serializers.DateTimeField(allow_null=True, required=False)
    end_date = serializers.DateTimeField(allow_null=True, required=False)


def prepare(raw, context):
    if not isinstance(raw, dict):
        raise serializers.ValidationError("Choose a JSON project archive.")
    if len(json.dumps(raw)) > 10_000_000:
        raise serializers.ValidationError("Archives must be at most 10 MB.")
    if "user_stories" in raw:
        try:
            raw = taiga_pack(raw)
        except (KeyError, TypeError, ValueError, AttributeError):
            raise serializers.ValidationError("The Taiga archive has an invalid structure.")
    if raw.get("format") != "qwertyqas-planning-v1":
        raise serializers.ValidationError(
            "Unsupported archive format. Use a Taiga JSON project export or Qwertyqas planning pack."
        )
    parsed = {}
    for name, serializer, limit in (("states", PackState, 200), ("items", PackItem, 5000), ("cycles", PackCycle, 200)):
        data = raw.get(name, [])
        if not isinstance(data, list) or len(data) > limit:
            raise serializers.ValidationError(f"{name} must contain at most {limit} records.")
        validation = serializer(data=data, many=True)
        validation.is_valid(raise_exception=True)
        parsed[name] = validation.validated_data
        if len({row["key"] for row in data}) != len(data):
            raise serializers.ValidationError(f"Duplicate {name} identifiers.")
    config = raw.get("config", {})
    if not isinstance(config, dict):
        raise serializers.ValidationError("The project configuration must be an object.")
    validation = AgileConfigurationInput(
        data={
            "version": 0,
            "lanes": [],
            "estimation_roles": [],
            "custom_fields": [],
            **{name: value for name, value in config.items() if name not in ("workflows", "roles")},
            "wip_limits": {},
        },
        context={
            **context,
            "config": type(
                "EmptyConfig", (), {"lanes": [], "estimation_roles": [], "custom_fields": [], "severities": []}
            )(),
        },
    )
    validation.is_valid(raise_exception=True)
    parsed["config"] = validation.validated_data
    parsed["config"].pop("version")
    fake_config = type("ImportConfig", (), parsed["config"])()
    fake_config.severities = parsed["config"].get("severities", [])
    fake_config.priorities = parsed["config"].get("priorities", [])
    fake_config.issue_types = parsed["config"].get("issue_types", [])
    levels = {option["id"]: option["level"] for option in fake_config.priorities}
    states = {row["key"] for row in parsed["states"]}
    workflow_keys = raw.get("workflow_keys", config.get("workflows", {}))
    if not isinstance(workflow_keys, dict) or any(
        kind not in ("story", "task", "issue", "epic")
        or not isinstance(values, list)
        or not values
        or not all(isinstance(value, str) and value in states for value in values)
        for kind, values in workflow_keys.items()
    ):
        raise serializers.ValidationError("Workflows must reference states in the archive.")
    parsed["workflow_keys"] = workflow_keys
    wip_keys = raw.get("wip_limit_keys", config.get("wip_limits", {}))
    if not isinstance(wip_keys, dict) or len(wip_keys) > 500:
        raise serializers.ValidationError("Invalid WIP limit mapping.")
    lanes = {row["id"] for row in parsed["config"]["lanes"]} | {"_unassigned"}
    for field, value in wip_keys.items():
        parts = field.split(":")
        if not (len(parts) == 1 and parts[0] in states or len(parts) == 2 and parts[0] in lanes and parts[1] in states):
            raise serializers.ValidationError("WIP limits must reference archive states and swimlanes.")
        serializers.IntegerField(min_value=1, max_value=10000).run_validation(value)
    parsed["wip_limit_keys"] = wip_keys
    cycles = {row["key"] for row in parsed["cycles"]}
    items = {row["key"]: row for row in parsed["items"]}
    for row in parsed["items"]:
        if (
            row.get("state_key")
            and row["state_key"] not in states
            or row.get("cycle_key")
            and row["cycle_key"] not in cycles
        ):
            raise serializers.ValidationError("An item references a missing state or sprint.")
        parent = items.get(row.get("parent_key"))
        if row.get("parent_key") and (
            not parent or parent.get("parent_key") or row["kind"] != "task" or parent["kind"] == "task"
        ):
            raise serializers.ValidationError("Tasks must reference a top-level story, issue or epic.")
        if (
            row["kind"] == "epic"
            and row["epic_keys"]
            or any(value not in items or items[value]["kind"] != "epic" for value in row["epic_keys"])
        ):
            raise serializers.ValidationError("Epic links must reference top-level epics in the archive.")
        validator = AgileItemInput(context={**context, "config": fake_config})
        row["role_points"] = validator.validate_role_points(row["role_points"])
        row["attributes"] = validator.validate_attributes(row["attributes"])
        validator.validate_severity(row["severity"])
        validator.validate_priority(row["agile_priority"])
        if row["agile_priority"]:
            row["priority"] = levels[row["agile_priority"]]
        validator.validate_issue_type(row["issue_type"])
        validator.validate_lane(row["lane"])
        row["description_html"] = html(row["description_html"])
        for field in ("backlog_order", "sprint_order", "kanban_order"):
            if row.get(field) is not None and not Decimal(str(row[field])).is_finite():
                raise serializers.ValidationError("Order values must be finite.")
        for comment in row["comments"]:
            comment["html"] = html(comment.get("html", ""))
            comment["author"] = str(comment.get("author", "Imported member"))[:255]
    pages = raw.get("pages", [])
    if not isinstance(pages, list) or len(pages) > 500:
        raise serializers.ValidationError("At most 500 wiki pages can be imported.")
    if any(not isinstance(page, dict) for page in pages):
        raise serializers.ValidationError("Each wiki page must be an object.")
    parsed["pages"] = [
        {
            "name": serializers.CharField(max_length=255).run_validation(page.get("name")),
            "html": html(page.get("html", "")),
            "slug": serializers.SlugField(max_length=255).run_validation(page.get("slug") or key(page.get("name"))),
        }
        for page in pages
    ]
    parsed["source"] = serializers.CharField(max_length=100).run_validation(raw.get("source", "planning-pack"))
    if not isinstance(raw.get("warnings", []), list):
        raise serializers.ValidationError("Archive warnings must be a list.")
    parsed["warnings"] = [str(value)[:500] for value in raw.get("warnings", [])[:50]]
    parsed["warnings"].append(
        "Only existing active members are assigned. No accounts are created. "
        "Role assignments and integration secrets are excluded."
    )
    return parsed


class AgilePortabilityEndpoint(ProjectPlanningEndpoint):
    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        if context["membership"].role < 20:
            raise PermissionDenied("Only administrators can export a project planning pack.")
        project = context["project"]
        config = configuration(project)
        pack = {
            "format": "qwertyqas-planning-v1",
            "source": str(project.id),
            "workflow_keys": config.workflows,
            "wip_limit_keys": config.wip_limits,
            "config": {
                field: getattr(config, field)
                for field in ("lanes", "estimation_roles", "custom_fields", "severities", "priorities", "issue_types")
            },
            "states": [
                {"key": str(state.id), "name": state.name, "group": state.group, "color": state.color or "#8892a4"}
                for state in State.objects.filter(project=project).exclude(group="triage")
            ],
            "cycles": [],
            "items": [],
            "pages": [],
            "warnings": [
                "Planning packs include work, comments and wiki text. Binary attachments, personal votes, "
                "watchers, audit history and external epic links are not included."
            ],
        }
        if request.query_params.get("template") != "true":
            query = item_query(project, request.user)
            if query.count() > 5000:
                raise serializers.ValidationError("Planning packs support at most 5,000 current work items.")
            ids = set(map(str, query.values_list("id", flat=True)))
            pack["cycles"] = [
                {"key": str(cycle.id), "name": cycle.name, "start_date": cycle.start_date, "end_date": cycle.end_date}
                for cycle in Cycle.objects.filter(project=project, archived_at__isnull=True)
            ]
            cycle_ids = {row["key"] for row in pack["cycles"]}
            for issue in query.prefetch_related("issue_comments__actor"):
                data = item_data(issue)
                metadata = issue.agile_meta[0] if issue.agile_meta else None
                pack["items"].append(
                    {
                        field: data[field]
                        for field in (
                            "name",
                            "kind",
                            "issue_type",
                            "lane",
                            "role_points",
                            "attributes",
                            "severity",
                            "priority",
                            "agile_priority",
                            "blocked_note",
                            "client_requirement",
                            "team_requirement",
                            "is_iocaine",
                            "target_date",
                        )
                    }
                    | {
                        "key": str(issue.id),
                        "state_key": str(issue.state_id) if issue.state_id else None,
                        "description_html": issue.description_html,
                        "parent_key": str(issue.parent_id) if issue.parent_id and str(issue.parent_id) in ids else None,
                        "cycle_key": next((row["id"] for row in data["cycles"] if row["id"] in cycle_ids), None),
                        "epic_keys": [value for value in data["epic_ids"] if value in ids],
                        "assignees": [person.email for person in issue.assignees.all()],
                        "tags": [label.name for label in issue.labels.all()],
                        "comments": [
                            {
                                "html": comment.comment_html,
                                "author": comment.actor.display_name if comment.actor else "Former member",
                            }
                            for comment in issue.issue_comments.all()
                        ],
                        **{
                            field: getattr(metadata, field) if metadata else None
                            for field in ("backlog_order", "sprint_order", "kanban_order")
                        },
                    }
                )
            pack["pages"] = [
                {
                    "name": page.name,
                    "html": page.description_html,
                    "slug": page.view_props.get("wiki_slug", key(page.id)),
                }
                for page in Page.objects.filter(
                    project_pages__project=project,
                    project_pages__deleted_at__isnull=True,
                    access=0,
                    archived_at__isnull=True,
                ).distinct()
            ]
        response = Response(pack)
        response["Content-Disposition"] = 'attachment; filename="qwertyqas-planning.json"'
        return response

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        if context["membership"].role < 20:
            raise PermissionDenied("Only administrators can import planning data.")
        uploaded = request.data.get("file")
        if uploaded is not None:
            if uploaded.size > 10_000_000:
                raise serializers.ValidationError("Choose a JSON file of at most 10 MB.")
            try:
                raw = json.load(uploaded)
            except (ValueError, UnicodeDecodeError):
                raise serializers.ValidationError("The file is not valid JSON.")
        else:
            raw = request.data.get("archive")
        pack = prepare(raw, context)
        summary = {
            "items": len(pack["items"]),
            "sprints": len(pack["cycles"]),
            "pages": len(pack["pages"]),
            "states": len(pack["states"]),
            "warnings": pack["warnings"],
        }
        if str(request.data.get("apply", "false")).lower() != "true":
            return Response({"preview": True, **summary})
        project = context["project"]
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [convert_uuid_to_integer(project.id)])
        Project.objects.select_for_update().get(pk=project.id)
        if Issue.objects.filter(
            project=project, external_source="planning-pack", external_id__startswith=pack["source"] + ":"
        ).exists():
            raise serializers.ValidationError("This archive has already been imported into the project.")
        config = configuration(project)
        for field, limit in (
            ("lanes", 30),
            ("estimation_roles", 20),
            ("custom_fields", 30),
            ("severities", 30),
            ("priorities", 30),
            ("issue_types", 30),
        ):
            current = {row["id"]: row for row in getattr(config, field)}
            for row in pack["config"].get(field, []):
                if row["id"] in current and current[row["id"]] != row:
                    raise serializers.ValidationError(
                        "An imported property conflicts with the existing configuration. Import into a new project."
                    )
                current[row["id"]] = row
            if len(current) > limit:
                raise serializers.ValidationError(
                    "The combined project schema exceeds the supported limit. Import into a new project."
                )
            setattr(config, field, list(current.values()))
        states, cycles, issues = {}, {}, {}
        for row in pack["states"]:
            state = State.objects.filter(project=project, name=row["name"]).first()
            if state and state.group != row["group"]:
                raise serializers.ValidationError(
                    f"State '{row['name']}' has a different group in this project. "
                    "Import into a new project or align the states first."
                )
            states[row["key"]] = state or State.objects.create(
                project=project, name=row["name"], group=row["group"], color=row["color"]
            )
        config.workflows = {
            **config.workflows,
            **{kind: [str(states[value].id) for value in values] for kind, values in pack["workflow_keys"].items()},
        }
        limits = dict(config.wip_limits)
        for field, value in pack["wip_limit_keys"].items():
            parts = field.split(":")
            mapped = str(states[parts[-1]].id)
            limits[(parts[0] + ":" if len(parts) == 2 else "") + mapped] = int(value)
        config.wip_limits = limits
        config.version += 1
        config.save()
        for row in pack["cycles"]:
            cycles[row["key"]] = Cycle.objects.create(
                project=project,
                name=row["name"],
                start_date=row.get("start_date"),
                end_date=row.get("end_date"),
                owned_by=request.user,
            )
        members = {
            membership.member.email.lower(): membership.member
            for membership in ProjectMember.objects.filter(
                project=project, is_active=True, role__gte=15
            ).select_related("member")
        }
        for row in sorted(pack["items"], key=lambda item: bool(item.get("parent_key"))):
            issue = Issue(
                project=project,
                name=row["name"],
                description_html=row["description_html"],
                state=states.get(row.get("state_key")),
                parent=issues.get(row.get("parent_key")),
                priority=row["priority"],
                target_date=row["target_date"],
                external_source="planning-pack",
                external_id=pack["source"] + ":" + row["key"],
            )
            issue.save()
            issues[row["key"]] = issue
            AgileWorkItem.objects.create(
                project=project,
                issue=issue,
                **{
                    field: row[field]
                    for field in (
                        "kind",
                        "issue_type",
                        "lane",
                        "severity",
                        "blocked_note",
                        "client_requirement",
                        "team_requirement",
                        "is_iocaine",
                        "role_points",
                        "attributes",
                    )
                },
                priority=row["agile_priority"],
                **{field: row.get(field) for field in ("backlog_order", "sprint_order", "kanban_order")},
            )
            if row.get("cycle_key"):
                CycleIssue.objects.create(project=project, issue=issue, cycle=cycles[row["cycle_key"]])
            for address in set(row["assignees"]):
                if address.lower() in members:
                    IssueAssignee.objects.create(project=project, issue=issue, assignee=members[address.lower()])
            for name in set(row["tags"]):
                label, _ = Label.objects.get_or_create(project=project, workspace=project.workspace, name=name)
                IssueLabel.objects.create(project=project, issue=issue, label=label)
            for comment in row["comments"]:
                IssueComment.objects.create(
                    project=project,
                    issue=issue,
                    actor=request.user,
                    comment_html=f"<p>Imported comment by {escape(comment['author'])}</p>{comment['html']}",
                )
        for row in pack["items"]:
            if row["epic_keys"]:
                AgileWorkItem.objects.get(issue=issues[row["key"]]).epics.set(
                    [issues[value] for value in row["epic_keys"]]
                )
        used_slugs = set(
            Page.objects.filter(project_pages__project=project, project_pages__deleted_at__isnull=True).values_list(
                "view_props__wiki_slug", flat=True
            )
        )
        for row in pack["pages"]:
            page = Page(
                workspace=project.workspace, owned_by=request.user, name=row["name"], description_html=row["html"]
            )
            wiki_slug = row["slug"] if row["slug"] not in used_slugs else row["slug"][:245] + "-" + str(page.id)[:8]
            used_slugs.add(wiki_slug)
            page.view_props = {"wiki_slug": wiki_slug, "full_width": False}
            page.save()
            ProjectPage.objects.create(project=project, page=page, workspace=project.workspace)
        return Response({"imported": True, **summary}, status=201)
