import pytest

from plane.db.models import Project, ProjectMember, State


# Shared by the Agile test modules; modules that define their own `project` fixture override this one.
@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Agile", identifier="AG", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    State.objects.create(project=project, name="Backlog", group="backlog", default=True)
    return project
