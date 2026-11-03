from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import Issue, Page, ProjectBoard, ProjectBoardCard, ProjectIdea, ProjectPage
from plane.db.models.api import APIToken
from plane.tests.contract.app.test_agile import config, path
from plane.tests.contract.app.test_planning import member

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.mark.parametrize("kind", ["idea", "card"])
def test_editing_permission_cannot_create_work_through_conversion(session_client, project, kind):
    client, user = member(project)
    config(
        session_client,
        project,
        roles=[
            {
                "id": "editor",
                "name": "Editor without creation",
                "permissions": ["view_work", "edit_work"],
                "members": [str(user.id)],
            }
        ],
    )
    base = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/"
    if kind == "idea":
        record = ProjectIdea(project=project, title="Restricted idea", created_by=user)
        record.save(disable_auto_set_user=True)
        endpoint = f"{base}ideas/{record.id}/convert/"
    else:
        board = ProjectBoard(project=project, name="Restricted board", created_by=user)
        board.save(disable_auto_set_user=True)
        record = ProjectBoardCard(project=project, board=board, title="Restricted card", created_by=user)
        record.save(disable_auto_set_user=True)
        endpoint = f"{base}boards/{board.id}/cards/{record.id}/convert/"
    before = Issue.objects.filter(project=project).count()
    response = client.post(endpoint, {}, format="json")
    assert response.status_code == 403, response.data
    assert Issue.objects.filter(project=project).count() == before
    record.refresh_from_db()
    assert record.issue_id is None


@pytest.mark.parametrize("slug", ["pages", "wiki", "cycles", "reports", "members"])
def test_workspace_names_cannot_select_the_required_permission(session_client, project, slug):
    workspace = project.workspace
    workspace.slug = slug
    workspace.save()
    client, user = member(project)
    config(
        session_client,
        project,
        roles=[
            {
                "id": "writer",
                "name": "Writer",
                "permissions": ["view_work", "create_work"],
                "members": [str(user.id)],
            }
        ],
    )
    assert client.get(path(project)).status_code == 200
    response = client.post(path(project), {"names": ["Allowed creation"]}, format="json")
    assert response.status_code == 201, response.data


@pytest.mark.parametrize(
    "slug,permission", [("pages", "manage_wiki"), ("cycles", "plan_sprints"), ("reports", "view_reports")]
)
def test_workspace_name_cannot_bypass_work_creation_permission(session_client, project, slug, permission):
    workspace = project.workspace
    workspace.slug = slug
    workspace.save()
    client, user = member(project)
    config(
        session_client,
        project,
        roles=[
            {
                "id": "restricted",
                "name": "Restricted",
                "permissions": ["view_work", permission],
                "members": [str(user.id)],
            }
        ],
    )
    response = client.post(path(project), {"names": ["Forbidden creation"]}, format="json")
    assert response.status_code == 403, response.data
    assert not Issue.objects.filter(project=project).exists()


@pytest.mark.parametrize("can_create", [False, True])
def test_api_key_routes_apply_work_creation_roles(session_client, project, can_create):
    workspace = project.workspace
    workspace.slug = "pages"
    workspace.save()
    _, user = member(project)
    permissions = ["view_work", "create_work"] if can_create else ["view_work", "manage_wiki"]
    config(
        session_client,
        project,
        roles=[
            {
                "id": "api_writer",
                "name": "API writer",
                "permissions": permissions,
                "members": [str(user.id)],
            }
        ],
    )
    token = APIToken.objects.create(user=user, label="Isolated security test", token=uuid4().hex)
    client = APIClient()
    client.credentials(HTTP_X_API_KEY=token.token)
    endpoint = f"/api/v1/workspaces/{workspace.slug}/projects/{project.id}/work-items/"
    response = client.post(endpoint, {"name": "API creation"}, format="json")
    assert response.status_code == (201 if can_create else 403), response.data
    assert Issue.objects.filter(project=project, name="API creation").exists() is can_create


def test_planning_pack_does_not_export_another_members_private_page(session_client, project):
    _, user = member(project)
    private = Page.objects.create(
        workspace=project.workspace,
        name="Private secret",
        description_html="<p>PRIVATE-CONTENT</p>",
        owned_by=user,
        access=1,
    )
    public = Page.objects.create(
        workspace=project.workspace, name="Team guide", description_html="<p>TEAM-CONTENT</p>", owned_by=user, access=0
    )
    for page in (private, public):
        ProjectPage.objects.create(project=project, workspace=project.workspace, page=page)
    response = session_client.get(path(project, "portability/"))
    assert response.status_code == 200, response.data
    assert [page["name"] for page in response.data["pages"]] == ["Team guide"]
    assert "PRIVATE-CONTENT" not in str(response.data)


@pytest.mark.parametrize(
    "suffix",
    [
        "agile/backlog/",
        "agile/configuration/",
        "agile/portability/",
        "agile/wiki/",
        "budget/",
        "boards/",
        "goals/",
        "time-entries/",
    ],
)
def test_added_project_tools_require_authentication(project, suffix):
    response = APIClient().get(f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/{suffix}")
    assert response.status_code in (401, 403)
