import csv
import io
from datetime import timedelta

import pytest
from django.utils import timezone

from plane.db.models import (
    AgileChange,
    AgileWorkItem,
    Cycle,
    CycleIssue,
    Issue,
    IssueActivity,
    Project,
    ProjectMember,
    State,
)
from plane.tests.contract.app.test_planning import member


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def path(project, suffix="backlog/"):
    return f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/agile/{suffix}"


def config(client, project, **kwargs):
    data = {
        "version": 0,
        "lanes": [{"id": "delivery", "name": "Delivery"}],
        "estimation_roles": [{"id": "design", "name": "Design"}, {"id": "dev", "name": "Development"}],
        "custom_fields": [],
        "wip_limits": {},
    }
    data.update(kwargs)
    response = client.patch(path(project, "configuration/"), data, format="json")
    assert response.status_code == 200, response.data
    return response.data


def create(client, project, names=None, kind="story", parent=None):
    response = client.post(
        path(project),
        {"names": names or ["Ship a feature"], "kind": kind, "parent_id": str(parent) if parent else None},
        format="json",
    )
    assert response.status_code == 201, response.data
    return response.data


def patch(client, project, item, **data):
    return client.patch(path(project, f"items/{item['id']}/"), {"version": item["version"], **data}, format="json")


def test_existing_work_items_are_reused_and_classification_filters_include_unconfigured_items(session_client, project):
    story = Issue.objects.create(project=project, name="Existing story")
    task = Issue.objects.create(project=project, name="Existing task", parent=story)
    assert session_client.get(path(project)).data["count"] == 2
    assert session_client.get(path(project), {"kind": "story"}).data["results"][0]["id"] == str(story.id)
    assert session_client.get(path(project), {"kind": "task"}).data["results"][0]["id"] == str(task.id)
    assert session_client.get(path(project), {"severity": "normal"}).data["count"] == 2
    assert session_client.get(path(project), {"lane": "_unassigned"}).data["count"] == 2
    assert AgileWorkItem.objects.count() == 0


def test_bulk_create_keeps_normal_work_items_and_task_parent(session_client, project):
    stories = create(session_client, project, ["Story one", "Story two"])
    tasks = create(session_client, project, ["Task one", "Task two"], "task", stories[0]["id"])
    assert len(tasks) == 2
    assert tasks[0]["parent_id"] == stories[0]["id"]
    assert Issue.issue_objects.filter(project=project).count() == 4
    assert (
        session_client.post(
            path(project), {"names": ["Nested task"], "kind": "task", "parent_id": tasks[0]["id"]}, format="json"
        ).status_code
        == 400
    )


@pytest.mark.parametrize("names", [[], ["a"] * 51, [" "], ["a" * 256]])
def test_bulk_create_validates_all_titles_before_writing(session_client, project, names):
    response = session_client.post(path(project), {"names": names}, format="json")
    assert response.status_code == 400
    assert Issue.issue_objects.filter(project=project).count() == 0


def test_config_admin_only_versioned_and_preserves_stored_identifiers(session_client, project):
    client, _ = member(project)
    data = config(session_client, project)
    assert data["version"] == 1
    assert client.get(path(project, "configuration/")).data["can_configure"] is False
    assert client.patch(path(project, "configuration/"), data, format="json").status_code == 403
    data["version"] = 0
    assert session_client.patch(path(project, "configuration/"), data, format="json").status_code == 409
    data["version"] = 1
    data["lanes"] = []
    assert session_client.patch(path(project, "configuration/"), data, format="json").status_code == 400


def test_role_points_requirements_blocked_reason_lane_and_conflict(session_client, project):
    config(session_client, project)
    item = create(session_client, project)[0]
    changed = patch(
        session_client,
        project,
        item,
        role_points={"design": "0", "dev": "2.50"},
        severity="critical",
        blocked_note="Waiting for sign-off",
        lane="delivery",
        client_requirement=True,
        team_requirement=True,
    )
    assert changed.status_code == 200, changed.data
    assert changed.data["total_role_points"] == "2.50"
    assert changed.data["role_points"]["design"] == "0"
    assert (
        session_client.get(path(project), {"blocked": True, "lane": "delivery", "severity": "critical"}).data["count"]
        == 1
    )
    assert patch(session_client, project, item, blocked_note="Wrong overwrite").status_code == 409
    reset = patch(session_client, project, changed.data, blocked_note="", role_points={"dev": None})
    assert reset.data["total_role_points"] == "0"
    assert reset.data["role_points"]["dev"] is None
    assert session_client.get(path(project), {"blocked": True}).data["count"] == 0
    assert AgileChange.objects.filter(issue_id=item["id"]).count() == 2
    history = session_client.get(path(project, f"items/{item['id']}/history/"))
    assert history.status_code == 200
    assert history.data["results"][0]["changes"]["blocked_note"]["before"] == "Waiting for sign-off"


@pytest.mark.parametrize(
    "points",
    [
        {"unknown": "2"},
        {"dev": "NaN"},
        {"dev": "Infinity"},
        {"dev": "-1"},
        {"dev": "10001"},
        {"dev": "1.234"},
        {"dev": True},
    ],
)
def test_invalid_role_estimates_rejected(session_client, project, points):
    config(session_client, project)
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, role_points=points).status_code == 400


def test_custom_property_types_merge_and_clear_without_losing_other_values(session_client, project):
    fields = [
        {"id": "text", "name": "Text", "type": "text"},
        {"id": "notes", "name": "Notes", "type": "multiline"},
        {"id": "due", "name": "Review", "type": "date"},
        {"id": "url", "name": "Reference", "type": "url"},
        {"id": "size", "name": "Size", "type": "number"},
        {"id": "ready", "name": "Ready", "type": "checkbox"},
        {"id": "decision", "name": "Decision", "type": "select", "options": ["Yes", "No"]},
    ]
    config(session_client, project, custom_fields=fields)
    item = create(session_client, project)[0]
    properties = {
        "text": "<script>plain text</script>",
        "notes": "First\nSecond",
        "due": "2026-12-01",
        "url": "https://example.com/path",
        "size": "12.345678",
        "ready": True,
        "decision": "Yes",
    }
    changed = patch(session_client, project, item, attributes=properties)
    assert changed.status_code == 200, changed.data
    assert changed.data["attributes"] == properties
    cleared = patch(session_client, project, changed.data, attributes={"due": None})
    assert cleared.data["attributes"]["due"] is None
    assert cleared.data["attributes"]["size"] == "12.345678"
    assert cleared.data["attributes"]["ready"] is True


@pytest.mark.parametrize(
    "field,value",
    [
        ("date", "2026-02-30"),
        ("url", "javascript:alert(1)"),
        ("number", True),
        ("number", "NaN"),
        ("checkbox", "false"),
        ("select", "Other"),
    ],
)
def test_invalid_custom_properties_rejected(session_client, project, field, value):
    schema = {"id": "value", "name": "Value", "type": field}
    if field == "select":
        schema["options"] = ["One"]
    config(session_client, project, custom_fields=[schema])
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, attributes={"value": value}).status_code == 400


def test_epic_links_and_conversion_keep_the_same_issue(session_client, project):
    epic = create(session_client, project, ["Release"], "epic")[0]
    issue = create(session_client, project, ["Investigate"], "issue")[0]
    linked = patch(session_client, project, issue, kind="story", epic_ids=[epic["id"]])
    assert linked.status_code == 200, linked.data
    assert linked.data["id"] == issue["id"]
    assert linked.data["epic_ids"] == [epic["id"]]
    assert patch(session_client, project, epic, kind="story").status_code == 400
    assert patch(session_client, project, epic, epic_ids=[epic["id"]]).status_code == 400
    assert Issue.issue_objects.filter(project=project).count() == 2


def test_cycle_allocation_moves_children_and_records_activity(session_client, project, create_user):
    story = create(session_client, project)[0]
    task = create(session_client, project, ["Child"], "task", story["id"])[0]
    cycle = Cycle.objects.create(project=project, name="Sprint", owned_by=create_user)
    other = Cycle.objects.create(project=project, name="Next sprint", owned_by=create_user)
    data = {"issue_ids": [story["id"]], "cycle_id": str(cycle.id)}
    moved = session_client.post(path(project, "assign/"), data, format="json")
    assert moved.status_code == 200, moved.data
    assert moved.data["updated"] == 2
    assert CycleIssue.objects.filter(cycle=cycle).count() == 2
    assert session_client.get(path(project), {"cycle": "backlog"}).data["count"] == 0
    data["cycle_id"] = str(other.id)
    assert session_client.post(path(project, "assign/"), data, format="json").status_code == 200
    assert CycleIssue.objects.filter(cycle=cycle).count() == 0
    assert CycleIssue.objects.filter(cycle=other).count() == 2
    activities = IssueActivity.objects.filter(issue_id=task["id"], field="cycle").order_by("created_at")
    assert activities.count() == 2
    assert activities.last().old_identifier == cycle.id
    assert activities.last().new_identifier == other.id
    data["cycle_id"] = None
    assert session_client.post(path(project, "assign/"), data, format="json").status_code == 200
    assert CycleIssue.objects.filter(project=project).count() == 0
    assert session_client.get(path(project), {"cycle": "backlog"}).data["count"] == 2


def test_completed_cycle_rejects_new_allocation(session_client, project, create_user):
    item = create(session_client, project)[0]
    ended = Cycle.objects.create(
        project=project, name="Ended", owned_by=create_user, end_date=timezone.now() - timedelta(days=1)
    )
    assert (
        session_client.post(
            path(project, "assign/"), {"issue_ids": [item["id"]], "cycle_id": str(ended.id)}, format="json"
        ).status_code
        == 400
    )
    assert CycleIssue.objects.count() == 0


def test_reordering_handles_duplicate_legacy_ranks(session_client, project):
    items = create(session_client, project, ["A", "B", "C"])
    Issue.objects.filter(project=project).update(sort_order=100)
    result = session_client.post(
        path(project, f"items/{items[2]['id']}/reorder/"),
        {"anchor_id": items[0]["id"], "position": "before"},
        format="json",
    )
    assert result.status_code == 200, result.data
    ids = [row["id"] for row in session_client.get(path(project)).data["results"]]
    assert ids.index(items[2]["id"]) + 1 == ids.index(items[0]["id"])
    assert AgileWorkItem.objects.filter(project=project, backlog_order__isnull=False).count() == 3


def test_read_scope_filters_hidden_items_and_wip_counts_are_not_page_counts(session_client, project):
    items = create(session_client, project, [str(index) for index in range(50)])
    create(session_client, project, ["Extra"])
    Issue.objects.create(project=project, name="Draft", is_draft=True)
    Issue.objects.create(project=project, name="Archived", archived_at=timezone.now().date())
    result = session_client.get(path(project))
    assert result.data["count"] == 51
    assert len(result.data["results"]) == 50
    assert result.data["next_page"] == 2
    state = State.objects.get(project=project)
    data = config(session_client, project, wip_limits={str(state.id): 10})
    assert data["states"][0]["count"] == 51
    assert session_client.get(path(project), {"page": 2}).data["results"][0]["name"] == "Extra"
    assert session_client.get(path(project), {"search": "Extra"}).data["count"] == 1
    hidden = Issue.objects.get(project=project, name="Draft")
    assert session_client.get(path(project, f"items/{hidden.id}/")).status_code == 404
    assert items[0]["kind"] == "story"


@pytest.mark.parametrize("role,active,workspace_active", [(5, True, True), (15, False, True), (15, True, False)])
def test_guest_and_inactive_members_denied_all_agile_endpoints(session_client, project, role, active, workspace_active):
    item = create(session_client, project)[0]
    client, _ = member(project, role, active, workspace_active)
    for suffix in ("backlog/", "configuration/", "cycles/", f"items/{item['id']}/", f"items/{item['id']}/history/"):
        assert client.get(path(project, suffix)).status_code == 403
    assert client.post(path(project), {"names": ["Denied"]}, format="json").status_code == 403
    assert patch(client, project, item, kind="issue").status_code == 403
    assert (
        client.post(path(project, "assign/"), {"issue_ids": [item["id"]], "cycle_id": None}, format="json").status_code
        == 403
    )


def test_foreign_project_objects_are_rejected_atomically(session_client, project, create_user):
    other = Project.objects.create(workspace=project.workspace, name="Private", identifier="PRIVATE")
    foreign = Issue.objects.create(project=other, name="Private item")
    AgileWorkItem.objects.create(project=other, issue=foreign, kind="epic")
    cycle = Cycle.objects.create(project=other, name="Private sprint", owned_by=create_user)
    item = create(session_client, project)[0]
    assert session_client.get(path(project, f"items/{foreign.id}/")).status_code == 404
    assert patch(session_client, project, item, epic_ids=[str(foreign.id)]).status_code == 400
    assert (
        session_client.post(
            path(project, "assign/"), {"issue_ids": [item["id"], str(foreign.id)], "cycle_id": None}, format="json"
        ).status_code
        == 400
    )
    assert (
        session_client.post(
            path(project, "assign/"), {"issue_ids": [item["id"]], "cycle_id": str(cycle.id)}, format="json"
        ).status_code
        == 400
    )
    assert (
        session_client.post(
            path(project, f"items/{item['id']}/reorder/"),
            {"anchor_id": str(foreign.id), "position": "before"},
            format="json",
        ).status_code
        == 404
    )
    assert session_client.get(path(other)).status_code == 403


def test_sprint_overview_counts_live_completed_and_blocked_items(session_client, project, create_user):
    item = create(session_client, project)[0]
    changed = patch(session_client, project, item, blocked_note="Waiting")
    assert changed.status_code == 200
    cycle = Cycle.objects.create(project=project, name="Sprint", owned_by=create_user)
    CycleIssue.objects.create(project=project, cycle=cycle, issue_id=item["id"])
    result = session_client.get(path(project, "cycles/"))
    assert result.status_code == 200, result.data
    assert result.data["results"][0]["total"] == 1
    assert result.data["results"][0]["blocked"] == 1
    done = State.objects.create(project=project, name="Done", group="completed")
    Issue.objects.filter(pk=item["id"]).update(state=done)
    assert session_client.get(path(project, "cycles/")).data["results"][0]["completed"] == 1


def test_task_promotion_detaches_parent_and_preserves_reference(session_client, project):
    story = create(session_client, project)[0]
    task = create(session_client, project, ["Promote me"], "task", story["id"])[0]
    promoted = patch(session_client, project, task, kind="story")
    assert promoted.status_code == 200, promoted.data
    assert promoted.data["parent_id"] is None
    assert promoted.data["identifier"] == task["identifier"]
    assert IssueActivity.objects.filter(issue_id=task["id"], field="parent").exists()


def test_swimlane_wip_counts_cover_entire_project_and_validate_lane_scope(session_client, project):
    state = State.objects.get(project=project)
    key = f"delivery:{state.id}"
    data = config(session_client, project, wip_limits={key: 1})
    first, second = create(session_client, project, ["First", "Second"])
    assert patch(session_client, project, first, lane="delivery").status_code == 200
    assert patch(session_client, project, second, lane="delivery").status_code == 200
    result = session_client.get(path(project, "configuration/"))
    assert result.data["lane_counts"]["delivery"][str(state.id)] == 2
    assert result.data["wip_limits"][key] == 1
    data["wip_limits"] = {f"private:{state.id}": 2}
    assert session_client.patch(path(project, "configuration/"), data, format="json").status_code == 400


def test_csv_export_applies_filters_and_neutralizes_spreadsheet_formulas(session_client, project):
    item = create(session_client, project, ["=HYPERLINK(unsafe)"])[0]
    create(session_client, project, ["Excluded"])
    response = session_client.get(path(project), {"search": "HYPERLINK", "export": "csv"})
    assert response.status_code == 200
    assert "text/csv" in response["Content-Type"]
    rows = list(csv.reader(io.StringIO(response.content.decode())))
    assert len(rows) == 2
    assert rows[1][0] == item["identifier"]
    assert rows[1][1] == "'=HYPERLINK(unsafe)"


def test_epic_progress_is_live_and_excludes_hidden_work(session_client, project):
    epic = create(session_client, project, ["Epic"], "epic")[0]
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, epic_ids=[epic["id"]]).status_code == 200
    result = session_client.get(path(project, f"items/{epic['id']}/"))
    assert result.data["linked_items"] == 1
    assert result.data["completed_linked_items"] == 0
    done = State.objects.create(project=project, name="Done", group="completed")
    Issue.objects.filter(pk=item["id"]).update(state=done)
    assert session_client.get(path(project, f"items/{epic['id']}/")).data["completed_linked_items"] == 1
    Issue.objects.filter(pk=item["id"]).update(is_draft=True)
    assert session_client.get(path(project, f"items/{epic['id']}/")).data["linked_items"] == 0


def test_votes_are_idempotent_and_only_caller_can_remove_their_vote(session_client, project):
    item = create(session_client, project)[0]
    client, _ = member(project)
    endpoint = path(project, f"items/{item['id']}/vote/")
    assert session_client.get(endpoint).data == {"votes": 0, "voted": False}
    assert session_client.post(endpoint).data == {"votes": 1, "voted": True}
    assert session_client.post(endpoint).data["votes"] == 1
    assert client.post(endpoint).data == {"votes": 2, "voted": True}
    assert session_client.delete(endpoint).data == {"votes": 1, "voted": False}
    assert session_client.delete(endpoint).data["votes"] == 1
    assert client.get(endpoint).data["voted"] is True


def test_cross_project_epics_respect_membership_and_progress_visibility(session_client, project, create_user):
    other = Project.objects.create(workspace=project.workspace, name="Other team", identifier="TEAM")
    ProjectMember.objects.create(project=other, member=create_user, role=20)
    epic = create(session_client, project, ["Cross-project release"], "epic")[0]
    child = create(session_client, other, ["Other team's story"])[0]
    linked = patch(session_client, other, child, epic_ids=[epic["id"]])
    assert linked.status_code == 200, linked.data
    assert session_client.get(path(other, "epics/")).data["results"][0]["id"] == epic["id"]
    assert session_client.get(path(project, f"items/{epic['id']}/")).data["linked_items"] == 1
    viewer, _ = member(project)
    assert viewer.get(path(project, f"items/{epic['id']}/")).data["linked_items"] == 0
    assert viewer.get(path(project, "epics/")).data["count"] == 1
    assert viewer.get(path(other, "epics/")).status_code == 403


def test_inaccessible_epic_links_are_preserved_and_redacted_from_history(session_client, project, create_user):
    other = Project.objects.create(workspace=project.workspace, name="Other team", identifier="TEAM")
    membership = ProjectMember.objects.create(project=other, member=create_user, role=20)
    epic = create(session_client, other, ["Restricted epic"], "epic")[0]
    child = create(session_client, project)[0]
    linked = patch(session_client, project, child, epic_ids=[epic["id"]])
    assert linked.status_code == 200
    membership.is_active = False
    membership.save()
    visible = session_client.get(path(project, f"items/{child['id']}/")).data
    assert visible["epic_ids"] == []
    changed = patch(session_client, project, visible, epic_ids=[], severity="important")
    assert changed.status_code == 200, changed.data
    assert AgileWorkItem.objects.get(issue_id=child["id"]).epics.filter(pk=epic["id"]).exists()
    history = session_client.get(path(project, f"items/{child['id']}/history/"))
    assert epic["id"] not in str(history.data)


def test_blocked_work_remains_in_unfiltered_backlog_and_export(session_client, project):
    blocked, other = create(session_client, project, ["Blocked delivery", "Ready delivery"])
    response = patch(session_client, project, blocked, blocked_note="Waiting for review")
    assert response.status_code == 200, response.data
    assert session_client.get(path(project)).data["count"] == 2
    assert session_client.get(path(project), {"blocked": "true"}).data["results"][0]["id"] == blocked["id"]
    assert session_client.get(path(project), {"blocked": "false"}).data["results"][0]["id"] == other["id"]
    exported = session_client.get(path(project), {"export": "csv"})
    assert exported.status_code == 200
    assert "Blocked delivery" in exported.content.decode()
