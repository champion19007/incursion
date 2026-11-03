from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import Issue, Project, ProjectBoard, ProjectBoardCard, ProjectMember, User, WorkspaceMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Boards", identifier="BOARD", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    return project


def base(project):
    return f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/"


def member(project, role=15, active=True):
    token = uuid4().hex
    user = User.objects.create(username=token, email=f"{token}@example.test")
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=role, is_active=active)
    ProjectMember.objects.create(project=project, member=user, role=role, is_active=active)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def create_board(client, project, **data):
    response = client.post(
        f"{base(project)}boards/", {"name": "Risk register", "template_id": "risk", **data}, format="json"
    )
    assert response.status_code == 201, response.data
    return response.data


def cards_url(project, board):
    return f"{base(project)}boards/{board['id']}/cards/"


def test_templates_and_independent_board_instances(session_client, project):
    templates = session_client.get(f"{base(project)}board-templates/")
    assert templates.status_code == 200
    assert templates.data[0]["id"] == "kanban"
    assert {template["id"] for template in templates.data} == {
        "kanban",
        "risk",
        "swot",
        "business_model",
        "meeting",
        "retrospective",
        "lean_canvas",
    }
    for template in templates.data:
        board = create_board(session_client, project, template_id=template["id"])
        assert board["fields"] == template["fields"]
    risk = create_board(session_client, project)
    modified = [*risk["fields"], {"id": "cost", "name": "Cost", "type": "number"}]
    updated = session_client.patch(f"{base(project)}boards/{risk['id']}/", {"fields": modified}, format="json")
    assert updated.status_code == 200, updated.data
    assert not any(field["id"] == "cost" for field in create_board(session_client, project)["fields"])


def test_typed_properties_patch_and_card_link(session_client, project):
    fields = [
        {"id": "text", "name": "Text", "type": "text"},
        {"id": "amount", "name": "Amount", "type": "number"},
        {"id": "date", "name": "Date", "type": "date"},
        {"id": "check", "name": "Check", "type": "checkbox"},
        {"id": "choice", "name": "Choice", "type": "select", "options": ["One", "Two"]},
    ]
    board = create_board(session_client, project, fields=fields)
    issue = Issue.objects.create(project=project, name="Mitigate")
    props = {"text": "Assess", "amount": 2.5, "date": "2026-12-01", "check": False, "choice": "One"}
    created = session_client.post(
        cards_url(project, board), {"title": "Risk", "properties": props, "issue_id": str(issue.id)}, format="json"
    )
    assert created.status_code == 201, created.data
    assert created.data["properties"] == props
    assert created.data["work_item"]["name"] == "Mitigate"
    url = f"{cards_url(project, board)}{created.data['id']}/"
    updated = session_client.patch(url, {"properties": {"amount": 0, "date": None}}, format="json")
    assert updated.status_code == 200
    assert updated.data["properties"]["amount"] == 0
    assert updated.data["properties"]["text"] == "Assess"
    assert updated.data["properties"]["check"] is False
    assert "date" not in updated.data["properties"]
    assert session_client.patch(url, {"is_archived": True}, format="json").data["is_archived"] is True


@pytest.mark.parametrize(
    "properties",
    [[], {"unknown": "x"}, {"likelihood": "Extreme"}, {"owner": ["not text"]}, {"review_date": "2026-02-30"}],
)
def test_invalid_properties_rejected(session_client, project, properties):
    board = create_board(session_client, project)
    response = session_client.post(
        cards_url(project, board), {"title": "Invalid", "properties": properties}, format="json"
    )
    assert response.status_code == 400, response.data
    assert not ProjectBoardCard.objects.filter(board_id=board["id"]).exists()


@pytest.mark.parametrize("value", [True, "12", 1e20])
def test_number_properties_require_bounded_numbers(session_client, project, value):
    board = create_board(session_client, project, fields=[{"id": "score", "name": "Score", "type": "number"}])
    assert (
        session_client.post(
            cards_url(project, board), {"title": "Invalid", "properties": {"score": value}}, format="json"
        ).status_code
        == 400
    )


def test_schema_changes_preserve_existing_data(session_client, project):
    board = create_board(session_client, project)
    url = f"{base(project)}boards/{board['id']}/"
    assert session_client.patch(url, {"fields": []}, format="json").status_code == 400
    changed = [dict(field) for field in board["fields"]]
    changed[0]["options"] = ["Only one"]
    assert session_client.patch(url, {"fields": changed}, format="json").status_code == 400
    changed[0] = {**board["fields"][0], "name": "Review state", "options": [*board["fields"][0]["options"], "Deferred"]}
    assert session_client.patch(url, {"fields": changed}, format="json").status_code == 200
    duplicate = [*changed, changed[0]]
    assert session_client.patch(url, {"fields": duplicate}, format="json").status_code == 400
    assert session_client.patch(url, {"template_id": "swot"}, format="json").status_code == 400


def test_owner_admin_and_member_permissions(session_client, project):
    owner, user = member(project)
    other, _ = member(project)
    board = create_board(owner, project)
    url = f"{base(project)}boards/{board['id']}/"
    assert other.get(url).status_code == 200
    assert other.patch(url, {"name": "Not mine"}, format="json").status_code == 403
    card = other.post(cards_url(project, board), {"title": "Member contribution"}, format="json")
    assert card.status_code == 201, card.data
    card_url = f"{cards_url(project, board)}{card.data['id']}/"
    assert owner.patch(card_url, {"title": "Not mine"}, format="json").status_code == 403
    assert other.patch(card_url, {"title": "Updated"}, format="json").status_code == 200
    assert session_client.patch(card_url, {"title": "Reviewed"}, format="json").status_code == 200
    assert ProjectBoard.objects.get(id=board["id"]).created_by_id == user.id


@pytest.mark.parametrize("role,active", [(5, True), (15, False)])
def test_guests_and_inactive_members_denied(session_client, project, role, active):
    board = create_board(session_client, project)
    client, _ = member(project, role, active)
    for suffix in ("boards/", "board-templates/", f"boards/{board['id']}/", f"boards/{board['id']}/cards/"):
        assert client.get(f"{base(project)}{suffix}").status_code == 403
    assert client.post(cards_url(project, board), {"title": "Denied"}, format="json").status_code == 403


def test_cross_project_board_card_and_work_item_scoping(session_client, project):
    other = Project.objects.create(name="Other", identifier="OTHER", workspace=project.workspace)
    board = create_board(session_client, project)
    private_board = ProjectBoard.objects.create(project=other, name="Other")
    issue = Issue.objects.create(project=other, name="Private")
    assert session_client.get(f"{base(project)}boards/{private_board.id}/").status_code == 404
    assert (
        session_client.post(
            cards_url(project, board), {"title": "Wrong item", "issue_id": str(issue.id)}, format="json"
        ).status_code
        == 400
    )
    private_card = ProjectBoardCard.objects.create(project=other, board=private_board, title="Private card")
    assert (
        session_client.patch(
            f"{cards_url(project, board)}{private_card.id}/", {"title": "Attack"}, format="json"
        ).status_code
        == 404
    )


def test_conversion_idempotent_and_archived_board_read_only(session_client, project):
    board = create_board(session_client, project)
    card = session_client.post(
        cards_url(project, board), {"title": "Mitigate", "description": "<script>bad</script>"}, format="json"
    )
    assert card.status_code == 201
    url = f"{cards_url(project, board)}{card.data['id']}/convert/"
    first = session_client.post(url, {}, format="json")
    again = session_client.post(url, {}, format="json")
    assert first.status_code == 201 and again.status_code == 200
    assert first.data["work_item"]["id"] == again.data["work_item"]["id"]
    assert Issue.issue_objects.filter(project=project).count() == 1
    assert "<script>" not in Issue.issue_objects.get(id=first.data["work_item"]["id"]).description_html
    archived = session_client.patch(f"{base(project)}boards/{board['id']}/", {"is_archived": True}, format="json")
    assert archived.status_code == 200
    assert session_client.post(cards_url(project, board), {"title": "No new work"}, format="json").status_code == 400
    assert (
        session_client.patch(
            f"{cards_url(project, board)}{card.data['id']}/", {"title": "Blocked"}, format="json"
        ).status_code
        == 400
    )
    assert session_client.get(cards_url(project, board)).data["count"] == 1


def test_pagination_search_and_payload_cannot_override_scope(session_client, project):
    board = create_board(session_client, project)
    for title in ("First", "Second", "Third"):
        response = session_client.post(
            cards_url(project, board),
            {"title": title, "board_id": str(uuid4()), "project_id": str(uuid4()), "created_by_id": str(uuid4())},
            format="json",
        )
        assert response.status_code == 201, response.data
    one = session_client.get(cards_url(project, board), {"page_size": 2})
    assert len(one.data["results"]) == 2 and one.data["count"] == 3 and one.data["next_page"] == 2
    assert session_client.get(cards_url(project, board), {"page": 2, "page_size": 2}).data["next_page"] is None
    assert session_client.get(cards_url(project, board), {"search": "Second"}).data["count"] == 1
    assert APIClient().get(f"{base(project)}boards/").status_code in (401, 403)
