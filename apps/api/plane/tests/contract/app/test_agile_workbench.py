import json

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from plane.db.models import (
    AgileChange,
    AgileSnapshot,
    AgileWorkItem,
    Cycle,
    Issue,
    IssueActivity,
    Page,
    Project,
    ProjectMember,
    State,
)
from plane.tests.contract.app.test_agile import config, create, patch, path
from plane.tests.contract.app.test_planning import member

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def move(client, project, item, **changes):
    return client.post(
        path(project, f"items/{item['id']}/move/"),
        {"version": item["version"], "expected_state": item["state_id"], **changes},
        format="json",
    )


def test_board_moves_are_persistent_audited_and_reject_stale_and_foreign_states(session_client, project, workspace):
    config(session_client, project)
    item = create(session_client, project)[0]
    done = State.objects.create(project=project, name="Done", group="completed")
    result = move(session_client, project, item, state_id=str(done.id), lane="delivery")
    assert result.status_code == 200, result.data
    assert result.data["state_id"] == str(done.id)
    assert result.data["lane"] == "delivery"
    assert Issue.objects.get(pk=item["id"]).completed_at is not None
    assert IssueActivity.objects.filter(issue_id=item["id"], field="state").count() == 1
    assert AgileChange.objects.filter(issue_id=item["id"]).get().changes["lane"]["after"] == "delivery"
    assert move(session_client, project, item, state_id=item["state_id"]).status_code == 409
    foreign = Project.objects.create(workspace=workspace, name="Private", identifier="PR")
    state = State.objects.create(project=foreign, name="Private state")
    assert move(session_client, project, result.data, state_id=str(state.id)).status_code == 404
    assert move(session_client, project, result.data, lane="missing").status_code == 400


def test_classification_workflow_and_custom_severity_validate(session_client, project):
    todo = State.objects.get(project=project)
    done = State.objects.create(project=project, name="Done", group="completed")
    config(
        session_client,
        project,
        severities=[{"id": "business", "name": "Business critical"}],
        workflows={"story": [str(todo.id)]},
    )
    item = create(session_client, project)[0]
    assert patch(session_client, project, item, severity="business").status_code == 200
    assert session_client.get(path(project), {"severity": "business"}).data["count"] == 1
    latest = session_client.get(path(project, f"items/{item['id']}/")).data
    assert move(session_client, project, latest, state_id=str(done.id)).status_code == 400
    assert patch(session_client, project, latest, severity="unknown").status_code == 400


def test_rich_text_custom_field_is_sanitized_before_storage(session_client, project):
    config(session_client, project, custom_fields=[{"id": "acceptance", "name": "Acceptance", "type": "richtext"}])
    item = create(session_client, project)[0]
    result = patch(
        session_client,
        project,
        item,
        attributes={
            "acceptance": '<p><strong>Safe</strong><img src="x" onerror="alert(1)"></p><script>alert(2)</script>'
        },
    )
    assert result.status_code == 200, result.data
    value = result.data["attributes"]["acceptance"]
    assert "<strong>Safe</strong>" in value
    assert "onerror" not in value and "<script" not in value


def test_ordering_is_independent_and_does_not_reorder_native_views(session_client, project):
    items = create(session_client, project, ["One", "Two", "Three"])
    original = list(Issue.objects.filter(project=project).order_by("sort_order", "id").values_list("id", "sort_order"))
    result = session_client.post(
        path(project, f"items/{items[2]['id']}/reorder/"),
        {"anchor_id": items[0]["id"], "position": "before", "order": "kanban"},
        format="json",
    )
    assert result.status_code == 200, result.data
    assert session_client.get(path(project), {"order": "kanban"}).data["results"][0]["id"] == items[2]["id"]
    assert session_client.get(path(project), {"order": "backlog"}).data["results"][0]["id"] == items[0]["id"]
    assert (
        list(Issue.objects.filter(project=project).order_by("sort_order", "id").values_list("id", "sort_order"))
        == original
    )


def test_archive_and_restore_keep_same_native_record(session_client, project):
    item = create(session_client, project)[0]
    assert move(session_client, project, item, archive=True).status_code == 200
    assert session_client.get(path(project)).data["count"] == 0
    assert session_client.get(path(project, "archive/")).data["results"][0]["id"] == item["id"]
    assert session_client.post(path(project, "archive/"), {"issue_id": item["id"]}, format="json").status_code == 200
    restored = session_client.get(path(project)).data["results"][0]
    assert restored["identifier"] == item["identifier"]
    assert move(session_client, project, item, archive=True).status_code == 409


def test_reports_do_not_double_count_tasks_or_invent_historical_samples(session_client, project):
    config(session_client, project)
    story = create(session_client, project)[0]
    task = create(session_client, project, ["Child"], "task", story["id"])[0]
    patch(session_client, project, story, role_points={"dev": "8"})
    patch(session_client, project, task, role_points={"dev": "3"})
    before = session_client.get(path(project, "reports/")).data
    assert before["current"]["points"] == "8"
    assert before["current"]["total"] == 1
    assert before["snapshots"] == []
    result = session_client.post(path(project, "reports/"), {}, format="json")
    assert result.status_code == 200, result.data
    assert len(result.data["snapshots"]) == 1
    assert result.data["recorded_from"] == timezone.localdate()
    assert result.data["forecast_sprints"] is None
    assert session_client.post(path(project, "reports/"), {}, format="json").status_code == 200
    assert AgileSnapshot.objects.filter(project=project, scope="project").count() == 1


def test_custom_roles_restrict_native_and_agile_routes_without_elevating_base_access(session_client, project):
    client, user = member(project)
    item = create(session_client, project)[0]
    data = config(
        session_client,
        project,
        roles=[
            {"id": "reviewer", "name": "Reviewer", "permissions": ["view_work", "comment"], "members": [str(user.id)]}
        ],
    )
    assert client.get(path(project)).status_code == 200
    assert patch(client, project, item, blocked_note="No").status_code == 403
    assert client.post(path(project), {"names": ["No"]}, format="json").status_code == 403
    native = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/issues/{item['id']}/"
    assert client.patch(native, {"name": "Forbidden"}, format="json").status_code == 403
    assert client.delete(native).status_code == 403
    assert client.get(path(project, "reports/")).status_code == 403
    assert client.get(path(project), {"export": "csv"}).status_code == 403
    assert client.patch(path(project, "configuration/"), data, format="json").status_code == 403
    assert Issue.objects.get(pk=item["id"]).name != "Forbidden"


def test_roles_cannot_assign_administrators_unknown_members_or_duplicate_members(session_client, project, create_user):
    bad = {"id": "bad", "name": "Bad", "permissions": ["view_work"], "members": [str(create_user.id)]}
    response = session_client.patch(
        path(project, "configuration/"),
        {"version": 0, "lanes": [], "estimation_roles": [], "custom_fields": [], "wip_limits": {}, "roles": [bad]},
        format="json",
    )
    assert response.status_code == 400


def pack():
    return {
        "format": "qwertyqas-planning-v1",
        "source": "test-project",
        "config": {"lanes": [], "estimation_roles": [], "custom_fields": [], "wip_limits": {}},
        "states": [{"key": "todo", "name": "Imported ready", "group": "unstarted"}],
        "cycles": [],
        "items": [
            {"key": "story:1", "name": "Imported story", "kind": "story", "state_key": "todo"},
            {"key": "task:1", "name": "Imported task", "kind": "task", "state_key": "todo", "parent_key": "story:1"},
        ],
        "pages": [{"name": "Getting started", "slug": "getting-started", "html": "<p>Hello</p>"}],
    }


def test_archive_preview_does_not_write_then_import_is_atomic_and_idempotent(session_client, project):
    source = pack()
    preview = session_client.post(path(project, "portability/"), {"archive": source}, format="json")
    assert preview.status_code == 200, preview.data
    assert preview.data["items"] == 2
    assert Issue.objects.filter(project=project).count() == 0
    assert Page.objects.count() == 0
    result = session_client.post(path(project, "portability/"), {"archive": source, "apply": True}, format="json")
    assert result.status_code == 201, result.data
    story = Issue.objects.get(project=project, name="Imported story")
    assert Issue.objects.get(project=project, name="Imported task").parent_id == story.id
    assert Page.objects.get(name="Getting started").view_props["wiki_slug"] == "getting-started"
    assert (
        session_client.post(
            path(project, "portability/"), {"archive": source, "apply": True}, format="json"
        ).status_code
        == 400
    )
    assert Issue.objects.filter(project=project).count() == 2


@pytest.mark.parametrize("mutation", ["parent", "state", "script", "duplicate"])
def test_bad_archives_leave_project_unchanged(session_client, project, mutation):
    source = pack()
    if mutation == "parent":
        source["items"][1]["parent_key"] = "missing"
    if mutation == "state":
        source["items"][0]["state_key"] = "missing"
    if mutation == "script":
        source["items"][0]["attributes"] = {"missing": "value"}
    if mutation == "duplicate":
        source["items"].append(source["items"][0])
    result = session_client.post(path(project, "portability/"), {"archive": source, "apply": True}, format="json")
    assert result.status_code == 400, result.data
    assert Issue.objects.filter(project=project).count() == 0
    assert State.objects.filter(project=project).count() == 1


def test_taiga_source_format_imports_native_tasks_sprints_points_and_wiki(session_client, project):
    source = {
        "slug": "taiga-example",
        "name": "Taiga example",
        "roles": [{"name": "Developer", "computable": True}],
        "us_statuses": [{"name": "Ready", "color": "#0088aa", "is_closed": False}],
        "task_statuses": [{"name": "Done", "color": "#0088aa", "is_closed": True}],
        "milestones": [
            {"name": "Sprint 1", "estimated_start": "2026-11-01T00:00:00Z", "estimated_finish": "2026-11-15T00:00:00Z"}
        ],
        "user_stories": [
            {
                "ref": 1,
                "subject": "Taiga story",
                "status": "Ready",
                "milestone": "Sprint 1",
                "role_points": [{"role": "Developer", "points": "5"}],
            }
        ],
        "tasks": [{"ref": 2, "subject": "Taiga task", "status": "Done", "user_story": 1, "milestone": "Sprint 1"}],
        "wiki_pages": [{"slug": "home", "content": "Hello from Taiga"}],
    }
    uploaded = SimpleUploadedFile("taiga.json", json.dumps(source).encode(), content_type="application/json")
    result = session_client.post(path(project, "portability/"), {"file": uploaded, "apply": "true"}, format="multipart")
    assert result.status_code == 201, result.data
    assert Issue.objects.get(project=project, name="Taiga task").parent.name == "Taiga story"
    assert list(AgileWorkItem.objects.get(issue__name="Taiga story").role_points.values()) == ["5"]
    assert Cycle.objects.filter(project=project, name="Sprint 1").exists()


def test_pack_export_and_template_round_trip(session_client, project, workspace, create_user):
    config(session_client, project)
    item = create(session_client, project)[0]
    patch(session_client, project, item, blocked_note="Waiting", role_points={"dev": "2.5"})
    exported = session_client.get(path(project, "portability/"))
    assert exported.status_code == 200, exported.data
    assert len(exported.data["items"]) == 1
    template = session_client.get(path(project, "portability/"), {"template": "true"})
    assert template.data["items"] == []
    target = Project.objects.create(name="Target", identifier="TARGET", workspace=workspace)
    ProjectMember.objects.create(project=target, member=create_user, role=20)
    imported = session_client.post(
        path(target, "portability/"), {"archive": exported.data, "apply": True}, format="json"
    )
    assert imported.status_code == 201, imported.data
    assert Issue.objects.get(project=target).name == item["name"]
    assert AgileWorkItem.objects.get(project=target).blocked_note == "Waiting"


def test_member_cannot_read_or_apply_project_archives(session_client, project):
    client, _ = member(project)
    assert client.get(path(project, "portability/")).status_code == 403
    assert (
        client.post(path(project, "portability/"), {"archive": pack(), "apply": True}, format="json").status_code == 403
    )


def test_board_move_and_rank_are_one_atomic_operation(session_client, project):
    items = create(session_client, project, ["A", "B", "C"])
    state = State.objects.create(project=project, name="Doing", group="started")
    result = move(
        session_client, project, items[2], state_id=str(state.id), anchor_id=items[0]["id"], position="before"
    )
    assert result.status_code == 200, result.data
    ordered = session_client.get(path(project), {"order": "kanban"}).data["results"]
    assert ordered[0]["id"] == items[2]["id"]
    assert ordered[0]["state_id"] == str(state.id)
    native_order = session_client.get(path(project), {"order": "backlog"}).data["results"]
    assert native_order[0]["id"] == items[0]["id"]


def test_epic_counts_include_stories_in_multiple_visible_projects(session_client, project, workspace, create_user):
    other = Project.objects.create(name="Team two", identifier="TWO", workspace=workspace)
    ProjectMember.objects.create(project=other, member=create_user, role=20)
    State.objects.create(project=other, name="Ready", group="unstarted", default=True)
    epic = create(session_client, project, ["Cross-team epic"], "epic")[0]
    first = create(session_client, project, ["One"])[0]
    second = create(session_client, other, ["Two"])[0]
    assert patch(session_client, project, first, epic_ids=[epic["id"]]).status_code == 200
    assert patch(session_client, other, second, epic_ids=[epic["id"]]).status_code == 200
    result = session_client.get(path(project, f"items/{epic['id']}/"))
    assert result.data["linked_items"] == 2


def test_issue_types_filter_and_wiki_addresses_use_native_pages(session_client, project, create_user):
    config(session_client, project, issue_types=[{"id": "defect", "name": "Defect"}])
    item = create(session_client, project, ["Bug"], "issue")[0]
    changed = patch(session_client, project, item, issue_type="defect")
    assert changed.status_code == 200, changed.data
    assert session_client.get(path(project), {"issue_type": "defect"}).data["count"] == 1
    assert session_client.get(path(project), {"search": item["identifier"]}).data["count"] == 1
    created = session_client.post(path(project, "wiki/"), {"name": "Getting started", "slug": "start"}, format="json")
    assert created.status_code == 201, created.data
    page = Page.objects.get(pk=created.data["id"])
    assert page.owned_by_id == create_user.id
    assert session_client.get(path(project, "wiki/"), {"slug": "start"}).data["results"][0]["id"] == str(page.id)
    assert (
        session_client.post(path(project, "wiki/"), {"name": "Duplicate", "slug": "start"}, format="json").status_code
        == 400
    )
    assert (
        session_client.patch(path(project, "wiki/"), {"id": str(page.id), "slug": "welcome"}, format="json").status_code
        == 200
    )
    assert session_client.get(path(project, "wiki/"), {"slug": "welcome"}).data["count"] == 1


def test_wiki_role_policy_protects_http_and_collaborative_editing(session_client, project):
    from plane.db.models import ProjectPage

    client, user = member(project)
    page = Page.objects.create(
        workspace=project.workspace,
        name="Handbook",
        owned_by=project.project_projectmember.filter(role=20).first().member,
    )
    ProjectPage.objects.create(project=project, page=page, workspace=project.workspace)
    config(
        session_client,
        project,
        roles=[{"id": "reader", "name": "Reader", "permissions": ["view_work"], "members": [str(user.id)]}],
    )
    assert client.get(path(project, "policy/"), {"page_id": str(page.id)}).data["can_edit_wiki"] is False
    assert client.post(path(project, "wiki/"), {"name": "No"}, format="json").status_code == 403
    description_url = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/pages/{page.id}/description/"
    assert client.patch(description_url, {"description_html": "<p>Forbidden</p>"}, format="json").status_code == 403
    assert session_client.get(path(project, "policy/"), {"page_id": str(page.id)}).data["can_edit_wiki"] is True


def test_private_wiki_pages_do_not_leak_through_slug_lookup(session_client, project, create_user):
    from plane.db.models import ProjectPage

    client, _ = member(project)
    page = Page.objects.create(
        workspace=project.workspace,
        name="Private notes",
        owned_by=create_user,
        access=1,
        view_props={"wiki_slug": "private"},
    )
    ProjectPage.objects.create(project=project, page=page, workspace=project.workspace)
    assert client.get(path(project, "wiki/"), {"slug": "private"}).data["count"] == 0
    assert client.get(path(project, "policy/"), {"page_id": str(page.id)}).status_code == 404
