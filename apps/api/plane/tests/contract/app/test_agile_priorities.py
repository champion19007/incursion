import csv
import io

import pytest

from plane.db.models import AgileWorkItem, Issue, IssueActivity, Project, ProjectMember
from plane.tests.contract.app.test_agile import config, create, patch, path

pytestmark = [pytest.mark.contract, pytest.mark.django_db]

PRIORITIES = [
    {"id": "blocker", "name": "Blocker", "level": "urgent"},
    {"id": "nice", "name": "Nice to have", "level": "low"},
]


def test_custom_priority_sets_native_level_and_records_activity(session_client, project):
    config(session_client, project, priorities=PRIORITIES)
    item = create(session_client, project)[0]
    response = patch(session_client, project, item, priority="blocker")
    assert response.status_code == 200, response.data
    assert response.data["agile_priority"] == "blocker"
    assert response.data["priority"] == "urgent"
    assert Issue.objects.get(pk=item["id"]).priority == "urgent"
    activity = IssueActivity.objects.get(issue_id=item["id"], field="priority")
    assert (activity.old_value, activity.new_value) == ("none", "urgent")
    unknown = patch(session_client, project, response.data, priority="missing")
    assert unknown.status_code == 400
    assert "priority" in unknown.data


def test_priority_filter_and_csv_follow_the_native_level(session_client, project):
    config(session_client, project, priorities=PRIORITIES)
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, priority="blocker").status_code == 200
    found = session_client.get(path(project), {"priority": "blocker"})
    assert [row["id"] for row in found.data["results"]] == [item["id"]]
    assert session_client.get(path(project), {"priority": "nice"}).data["count"] == 0
    assert session_client.get(path(project), {"priority": "unknown"}).data["count"] == 0
    rows = list(csv.reader(io.StringIO(session_client.get(path(project), {"export": "csv"}).content.decode())))
    assert rows[1][rows[0].index("Priority")] == "Blocker"
    # Changing the native priority elsewhere makes the Agile label stop claiming "Blocker".
    Issue.objects.filter(pk=item["id"]).update(priority="low")
    assert session_client.get(path(project), {"priority": "blocker"}).data["count"] == 0
    rows = list(csv.reader(io.StringIO(session_client.get(path(project), {"export": "csv"}).content.decode())))
    assert rows[1][rows[0].index("Priority")] == "low"


def test_priority_vocabulary_keeps_identifiers_and_validates_levels(session_client, project):
    saved = config(session_client, project, priorities=PRIORITIES)
    assert saved["priorities"] == PRIORITIES
    base = {"version": saved["version"], "lanes": saved["lanes"], "estimation_roles": saved["estimation_roles"]}
    base |= {"custom_fields": [], "wip_limits": {}}
    removed = session_client.patch(
        path(project, "configuration/"), {**base, "priorities": PRIORITIES[:1]}, format="json"
    )
    assert removed.status_code == 400
    invalid = [*PRIORITIES, {"id": "odd", "name": "Odd", "level": "extreme"}]
    assert (
        session_client.patch(
            path(project, "configuration/"), {**base, "priorities": invalid}, format="json"
        ).status_code
        == 400
    )
    renamed = [{**PRIORITIES[0], "name": "Showstopper"}, PRIORITIES[1]]
    assert (
        session_client.patch(
            path(project, "configuration/"), {**base, "priorities": renamed}, format="json"
        ).status_code
        == 200
    )


def test_taiga_priorities_map_by_name_then_rank(session_client, project):
    source = {
        "slug": "taiga-priorities",
        "priorities": [
            {"name": "Low", "order": 1},
            {"name": "Normal", "order": 3},
            {"name": "High", "order": 5},
            {"name": "Showstopper", "order": 7},
        ],
        "issue_statuses": [{"name": "New", "is_closed": False}],
        "user_stories": [],
        "issues": [
            {"ref": 1, "subject": "Crash", "status": "New", "priority": "Showstopper"},
            {"ref": 2, "subject": "Typo", "status": "New", "priority": "Low"},
            {"ref": 3, "subject": "Feature", "status": "New", "priority": "Normal"},
        ],
    }
    preview = session_client.post(path(project, "portability/"), {"archive": source}, format="json")
    assert preview.status_code == 200, preview.data
    assert not any("retained in the description" in warning for warning in preview.data["warnings"])
    result = session_client.post(path(project, "portability/"), {"archive": source, "apply": True}, format="json")
    assert result.status_code == 201, result.data
    options = session_client.get(path(project, "configuration/")).data["priorities"]
    levels = {option["name"]: option["level"] for option in options}
    assert levels == {"Low": "low", "Normal": "medium", "High": "high", "Showstopper": "urgent"}
    crash = Issue.objects.get(project=project, name="Crash")
    assert crash.priority == "urgent"
    showstopper = next(option["id"] for option in options if option["name"] == "Showstopper")
    assert AgileWorkItem.objects.get(issue=crash).priority == showstopper
    assert Issue.objects.get(project=project, name="Feature").priority == "medium"


def test_priorities_survive_a_planning_pack_round_trip(session_client, project, workspace, create_user):
    config(session_client, project, priorities=PRIORITIES)
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, priority="nice").status_code == 200
    exported = session_client.get(path(project, "portability/"))
    assert exported.data["config"]["priorities"] == PRIORITIES
    target = Project.objects.create(name="Target", identifier="TGT", workspace=workspace)
    ProjectMember.objects.create(project=target, member=create_user, role=20)
    imported = session_client.post(
        path(target, "portability/"), {"archive": exported.data, "apply": True}, format="json"
    )
    assert imported.status_code == 201, imported.data
    copy = Issue.objects.get(project=target)
    assert (copy.priority, AgileWorkItem.objects.get(issue=copy).priority) == ("low", "nice")
