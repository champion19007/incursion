import base64

import pytest

from plane.db.models import Page, Project, ProjectMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Document templates", identifier="DOC", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    return project


def url(project):
    return f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/pages/"


def test_create_page_decodes_document_and_round_trips_content(session_client, project):
    binary = b"\x01\x04document-content"
    response = session_client.post(
        url(project),
        {
            "name": "Meeting notes",
            "access": 0,
            "description_html": "<h2>Agenda</h2><p>Topics to discuss.</p>",
            "description_binary": base64.b64encode(binary).decode(),
        },
        format="json",
    )
    assert response.status_code == 201, response.data
    page = Page.objects.get(id=response.data["id"])
    assert bytes(page.description_binary) == binary
    assert "Agenda" in page.description_html
    content = session_client.get(f"{url(project)}{page.id}/description/")
    assert content.status_code == 200
    assert b"".join(content.streaming_content) == binary


@pytest.mark.parametrize("binary", [None, ""])
def test_blank_page_creation_keeps_working(session_client, project, binary):
    response = session_client.post(url(project), {"name": "Blank page", "description_binary": binary}, format="json")
    assert response.status_code == 201, response.data
    assert Page.objects.get(id=response.data["id"]).description_binary is None


@pytest.mark.parametrize("binary", ["not-base64!", base64.b64encode(b"<script>alert(1)</script>").decode()])
def test_invalid_document_is_rejected_before_creating_a_page(session_client, project, binary):
    response = session_client.post(url(project), {"name": "Bad document", "description_binary": binary}, format="json")
    assert response.status_code == 400, response.data
    assert not Page.objects.filter(projects=project).exists()
