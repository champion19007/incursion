from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    Issue,
    IssueAssignee,
    Project,
    ProjectBoard,
    ProjectBoardCard,
    ProjectGoal,
    ProjectMember,
    State,
    TimeEntry,
    User,
    WorkspaceMember,
)


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Visible project", identifier="VISIBLE", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    State.objects.create(project=project, name="Backlog", group="backlog", default=True)
    return project


def url(project):
    return f"/api/workspaces/{project.workspace.slug}/portfolio/"


def test_project_counts_do_not_multiply_across_relations(session_client, project, create_user):
    yesterday = timezone.localdate() - timedelta(days=1)
    done = State.objects.create(project=project, name="Done", group="completed")
    cancelled = State.objects.create(project=project, name="Cancelled", group="cancelled")
    triage = State.objects.create(project=project, name="Triage", group="triage", is_triage=True)
    active = Issue.objects.create(project=project, name="Overdue", target_date=yesterday)
    Issue.objects.create(project=project, name="Done", state=done, target_date=yesterday)
    Issue.objects.create(project=project, name="Cancelled", state=cancelled, target_date=yesterday)
    for attributes in (
        {"is_draft": True},
        {"archived_at": yesterday},
        {"deleted_at": timezone.now()},
        {"state": triage},
    ):
        Issue.objects.create(project=project, name="Excluded", target_date=yesterday, **attributes)
    for status in ("planned", "achieved", "archived"):
        ProjectGoal.objects.create(project=project, title=status, status=status)
    board = ProjectBoard.objects.create(project=project, name="Risks", template="risk")
    for properties, archived in [
        ({"status": "Mitigating"}, False),
        ({}, False),
        ({"status": "Closed"}, False),
        ({}, True),
    ]:
        ProjectBoardCard.objects.create(
            project=project, board=board, title="Risk", properties=properties, is_archived=archived
        )
    archived_board = ProjectBoard.objects.create(project=project, name="Archived", template="risk", is_archived=True)
    ProjectBoardCard.objects.create(project=project, board=archived_board, title="Not open")
    TimeEntry.objects.create(
        project=project, issue=active, user=create_user, spent_on=timezone.localdate(), duration_minutes=30
    )
    response = session_client.get(url(project))
    assert response.status_code == 200, response.data
    row = response.data["results"][0]
    assert {
        key: row[key]
        for key in (
            "work_items",
            "completed_items",
            "overdue_items",
            "goal_count",
            "achieved_goals",
            "open_risks",
            "time_minutes",
        )
    } == {
        "work_items": 3,
        "completed_items": 1,
        "overdue_items": 1,
        "goal_count": 2,
        "achieved_goals": 1,
        "open_risks": 2,
        "time_minutes": 30,
    }


def test_membership_and_project_archival_scope(session_client, project, create_user):
    hidden = Project.objects.create(name="Not joined", identifier="HIDDEN", workspace=project.workspace)
    Issue.objects.create(project=hidden, name="Private work")
    assert session_client.get(url(project)).data["count"] == 1
    assert session_client.get(url(project), {"search": "HIDDEN"}).data["count"] == 0
    ProjectMember.objects.filter(project=project, member=create_user).update(is_active=False)
    assert session_client.get(url(project)).data["count"] == 0
    ProjectMember.objects.filter(project=project, member=create_user).update(is_active=True)
    project.archived_at = timezone.now()
    project.save()
    assert session_client.get(url(project)).data["count"] == 0


def test_time_totals_follow_personal_and_admin_timesheet_permissions(session_client, project, create_user):
    token = uuid4().hex
    user = User.objects.create(username=token, email=f"{token}@example.test")
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=15)
    ProjectMember.objects.create(project=project, member=user, role=15)
    issue = Issue.objects.create(project=project, name="Tracked work")
    for owner, minutes in ((create_user, 60), (user, 30)):
        TimeEntry.objects.create(
            project=project, issue=issue, user=owner, spent_on=timezone.localdate(), duration_minutes=minutes
        )
    client = APIClient()
    client.force_authenticate(user=user)
    personal = client.get(url(project)).data["results"][0]
    admin = session_client.get(url(project)).data["results"][0]
    assert personal["time_minutes"] == 30 and personal["time_scope"] == "mine"
    assert admin["time_minutes"] == 90 and admin["time_scope"] == "project"


def test_workload_is_scoped_and_counts_shared_assignments(session_client, project, create_user):
    create_user.display_name = "Owner"
    create_user.save()
    second = Project.objects.create(name="Second", identifier="SECOND", workspace=project.workspace)
    ProjectMember.objects.create(project=second, member=create_user, role=15)
    hidden = Project.objects.create(name="Hidden", identifier="HIDDEN", workspace=project.workspace)
    user = User.objects.create(
        username=uuid4().hex, email="portfolio-contributor@example.test", display_name="Contributor"
    )
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=15)
    ProjectMember.objects.create(project=project, member=user, role=15)
    first_issue = Issue.objects.create(
        project=project, name="Shared", target_date=timezone.localdate() - timedelta(days=1)
    )
    second_issue = Issue.objects.create(project=second, name="Also assigned", target_date=timezone.localdate())
    hidden_issue = Issue.objects.create(project=hidden, name="Never count")
    for issue, assignee in [
        (first_issue, create_user),
        (first_issue, user),
        (second_issue, create_user),
        (hidden_issue, create_user),
    ]:
        IssueAssignee.objects.create(project=issue.project, issue=issue, assignee=assignee)
    response = session_client.get(url(project), {"view": "workload", "page_size": 1})
    assert response.status_code == 200, response.data
    assert response.data["count"] == 2 and response.data["next_page"] == 2
    first = response.data["results"][0]
    assert (
        first["member_name"] == "Owner"
        and first["open_items"] == 2
        and first["overdue_items"] == 1
        and first["project_count"] == 2
    )
    found = session_client.get(url(project), {"view": "workload", "search": "Contributor"})
    assert found.data["count"] == 1 and found.data["results"][0]["open_items"] == 1


@pytest.mark.parametrize("role,active", [(5, True), (15, False)])
def test_workspace_guest_and_inactive_members_denied(project, role, active):
    token = uuid4().hex
    user = User.objects.create(username=token, email=f"{token}@example.test")
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=role, is_active=active)
    ProjectMember.objects.create(project=project, member=user, role=20)
    client = APIClient()
    client.force_authenticate(user=user)
    assert client.get(url(project)).status_code == 403
    assert client.get(url(project), {"view": "workload"}).status_code == 403


def test_device_timezone_changes_overdue_boundary(session_client, project, monkeypatch):
    Issue.objects.create(project=project, name="Due before local midnight", target_date="2026-11-01")
    monkeypatch.setattr(timezone, "now", lambda: datetime(2026, 11, 1, 20, 0, tzinfo=UTC))
    local = session_client.get(url(project), {"time_zone": "Asia/Calcutta"})
    utc = session_client.get(url(project), {"time_zone": "UTC"})
    assert local.data["today"] == "2026-11-02" and local.data["results"][0]["overdue_items"] == 1
    assert utc.data["today"] == "2026-11-01" and utc.data["results"][0]["overdue_items"] == 0


def test_project_pagination_search_and_invalid_filters(session_client, project, create_user):
    other = Project.objects.create(name="Another", identifier="ANOTHER", workspace=project.workspace)
    ProjectMember.objects.create(project=other, member=create_user, role=15)
    first = session_client.get(url(project), {"page_size": 1})
    assert first.data["count"] == 2 and len(first.data["results"]) == 1 and first.data["next_page"] == 2
    assert session_client.get(url(project), {"search": "VISIBLE"}).data["count"] == 1
    for params in ({"view": "unknown"}, {"page": 0}, {"page_size": 10000}, {"time_zone": "invalid"}):
        assert session_client.get(url(project), params).status_code == 400
    assert APIClient().get(url(project)).status_code in (401, 403)
