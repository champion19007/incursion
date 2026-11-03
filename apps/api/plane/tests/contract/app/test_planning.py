from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import Issue, Project, ProjectGoal, ProjectIdea, ProjectMember, State, User, WorkspaceMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Planning", identifier="PLAN", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    State.objects.create(project=project, name="Backlog", group="backlog", default=True)
    return project


def path(project, kind="goals", pk=None, action=""):
    base = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/{kind}/"
    return base + (f"{pk}/" if pk else "") + action


def member(project, role=15, active=True, workspace_active=True):
    token = uuid4().hex
    user = User.objects.create(email=f"{token}@example.test", username=token)
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=role, is_active=workspace_active)
    ProjectMember.objects.create(project=project, member=user, role=role, is_active=active)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def test_goal_lifecycle_with_live_work_item_progress(session_client, project, create_user):
    issue = Issue.objects.create(project=project, name="Deliver the release")
    response = session_client.post(
        path(project),
        {
            "title": "Launch",
            "target_date": "2026-12-01",
            "issue_ids": [str(issue.id)],
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    goal_id = response.data["id"]
    assert response.data["can_edit"] is True
    assert response.data["target_date"] == "2026-12-01"
    assert str(response.data["created_by_id"]) == str(create_user.id)
    assert response.data["work_items"][0]["completed"] is False
    done = State.objects.create(project=project, name="Done", group="completed")
    issue.state = done
    issue.save()
    listed = session_client.get(path(project))
    assert listed.status_code == 200
    assert listed.data["results"][0]["work_items"][0]["completed"] is True
    changed = session_client.patch(
        path(project, pk=goal_id), {"title": "Launch v2", "status": "achieved", "issue_ids": []}, format="json"
    )
    assert changed.status_code == 200, changed.data
    assert changed.data["work_items"] == []
    assert session_client.delete(path(project, pk=goal_id)).status_code == 204
    assert session_client.get(path(project)).data["count"] == 0
    assert ProjectGoal.all_objects.get(id=goal_id).deleted_at is not None
    assert Issue.issue_objects.filter(id=issue.id).exists()


def test_idea_conversion_is_idempotent_and_links_goal(session_client, project):
    goal = session_client.post(path(project), {"title": "Fewer support requests"}, format="json")
    idea = session_client.post(
        path(project, "ideas"),
        {
            "title": "Improve onboarding",
            "description": "<script>alert(1)</script>\nChecklist",
            "goal_id": str(goal.data["id"]),
        },
        format="json",
    )
    assert idea.status_code == 201, idea.data
    first = session_client.post(path(project, "ideas", idea.data["id"], "convert/"), {}, format="json")
    assert first.status_code == 201, first.data
    assert first.data["status"] == "accepted"
    assert first.data["work_item"]["identifier"] == "PLAN-1"
    work_id = first.data["work_item"]["id"]
    issue = Issue.issue_objects.get(id=work_id)
    assert "<script>" not in issue.description_html
    assert "&lt;script&gt;" in issue.description_html
    assert ProjectGoal.objects.get(id=goal.data["id"]).issues.filter(id=work_id).exists()
    again = session_client.post(path(project, "ideas", idea.data["id"], "convert/"), {}, format="json")
    assert again.status_code == 200, again.data
    assert again.data["work_item"]["id"] == work_id
    assert Issue.issue_objects.filter(project=project).count() == 1
    assert ProjectIdea.objects.filter(id=idea.data["id"]).exists()


def test_members_only_edit_their_own_items_but_admin_can_manage(session_client, project):
    client, user = member(project)
    for kind in ("goals", "ideas"):
        item = client.post(path(project, kind), {"title": f"Member {kind}"}, format="json")
        assert item.status_code == 201, item.data
        other, _ = member(project)
        assert other.get(path(project, kind)).data["results"][0]["can_edit"] is False
        assert other.patch(path(project, kind, item.data["id"]), {"title": "Other"}, format="json").status_code == 403
        assert other.delete(path(project, kind, item.data["id"])).status_code == 403
        if kind == "ideas":
            assert other.post(path(project, kind, item.data["id"], "convert/"), {}, format="json").status_code == 403
        assert (
            client.patch(path(project, kind, item.data["id"]), {"description": "Updated"}, format="json").status_code
            == 200
        )
        assert (
            session_client.patch(path(project, kind, item.data["id"]), {"title": "Reviewed"}, format="json").status_code
            == 200
        )
        model = ProjectGoal if kind == "goals" else ProjectIdea
        assert model.objects.get(id=item.data["id"]).created_by_id == user.id


@pytest.mark.parametrize("role,active,workspace_active", [(5, True, True), (15, False, True), (15, True, False)])
def test_guest_and_inactive_access_denied(project, session_client, role, active, workspace_active):
    client, _ = member(project, role, active, workspace_active)
    idea = session_client.post(path(project, "ideas"), {"title": "Protected"}, format="json")
    for kind in ("goals", "ideas", "planning/work-items"):
        assert client.get(path(project, kind)).status_code == 403
    for kind in ("goals", "ideas"):
        assert client.post(path(project, kind), {"title": "Denied"}, format="json").status_code == 403
    assert client.post(path(project, "ideas", idea.data["id"], "convert/"), {}, format="json").status_code == 403


def test_cross_project_links_and_object_access_are_rejected(session_client, project, create_user):
    other = Project.objects.create(name="Other", identifier="OTHER", workspace=project.workspace)
    issue = Issue.objects.create(project=other, name="Private")
    goal = ProjectGoal(project=other, title="Other goal", created_by=create_user)
    goal.save(disable_auto_set_user=True)
    assert (
        session_client.post(
            path(project), {"title": "Wrong issue", "issue_ids": [str(issue.id)]}, format="json"
        ).status_code
        == 400
    )
    assert (
        session_client.post(
            path(project, "ideas"), {"title": "Wrong goal", "goal_id": str(goal.id)}, format="json"
        ).status_code
        == 400
    )
    assert session_client.patch(path(project, pk=goal.id), {"title": "Attack"}, format="json").status_code == 404
    assert session_client.delete(path(project, pk=goal.id)).status_code == 404
    assert session_client.get(path(project, "planning/work-items")).data["count"] == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"title": " "},
        {"title": "x" * 256},
        {"title": "Valid", "status": "unknown"},
        {"title": "Valid", "target_date": "bad"},
        {"title": "Valid", "issue_ids": ["bad"]},
    ],
)
def test_goal_validation(session_client, project, payload):
    assert session_client.post(path(project), payload, format="json").status_code == 400
    assert not ProjectGoal.objects.filter(project=project).exists()


def test_pagination_and_search(session_client, project):
    for title in ("First", "Second", "Third"):
        assert session_client.post(path(project), {"title": title}, format="json").status_code == 201
    one = session_client.get(path(project), {"page_size": 2})
    two = session_client.get(path(project), {"page_size": 2, "page": 2})
    assert one.data["count"] == 3 and one.data["next_page"] == 2
    assert len(one.data["results"]) == 2 and len(two.data["results"]) == 1
    assert two.data["next_page"] is None
    assert session_client.get(path(project), {"search": "Second"}).data["count"] == 1
    assert session_client.get(path(project), {"page": 0}).status_code == 400
    assert session_client.get(path(project), {"page_size": 100000}).status_code == 400
    assert session_client.get(path(project, "planning/work-items"), {"search": "9" * 255}).status_code == 200


def test_archived_draft_deleted_issues_cannot_be_linked_or_exposed(session_client, project):
    for attrs in ({"archived_at": timezone.localdate()}, {"is_draft": True}, {"deleted_at": timezone.now()}):
        item = Issue.objects.create(project=project, name="Hidden", **attrs)
        response = session_client.post(
            path(project), {"title": "Invalid link", "issue_ids": [str(item.id)]}, format="json"
        )
        assert response.status_code == 400
    assert session_client.get(path(project, "planning/work-items")).data["count"] == 0


def test_payload_cannot_override_creator_project_or_work_item(session_client, project, create_user):
    for kind in ("goals", "ideas"):
        result = session_client.post(
            path(project, kind),
            {
                "title": "Safe",
                "created_by_id": str(uuid4()),
                "project_id": str(uuid4()),
                "issue_id": str(uuid4()),
            },
            format="json",
        )
        assert result.status_code == 201, result.data
        assert str(result.data["created_by_id"]) == str(create_user.id)
        if kind == "ideas":
            assert result.data["work_item"] is None


def test_wrong_slug_archived_project_and_unauthenticated_access(session_client, project):
    assert session_client.get(path(project).replace(project.workspace.slug, "wrong-slug")).status_code == 404
    assert APIClient().get(path(project)).status_code in (401, 403)
    project.archived_at = timezone.now()
    project.save()
    assert session_client.get(path(project)).status_code == 404


def test_conversion_will_not_duplicate_a_deleted_work_item(session_client, project):
    idea = session_client.post(path(project, "ideas"), {"title": "Keep the link"}, format="json")
    first = session_client.post(path(project, "ideas", idea.data["id"], "convert/"), {}, format="json")
    Issue.objects.filter(id=first.data["work_item"]["id"]).update(deleted_at=timezone.now())
    again = session_client.post(path(project, "ideas", idea.data["id"], "convert/"), {}, format="json")
    assert again.status_code == 400
    assert Issue.all_objects.filter(project=project).count() == 1
