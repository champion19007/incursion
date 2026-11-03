# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import Issue, Project, ProjectMember, TimeEntry, User, Workspace, WorkspaceMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Time tracking", identifier="TIME", workspace=workspace)
    ProjectMember.objects.create(project=project, workspace=workspace, member=create_user, role=20)
    return project


@pytest.fixture
def issue(project):
    return Issue.objects.create(project=project, workspace=project.workspace, name="Build a timesheet")


def url(project, entry=None):
    base = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/time-entries/"
    return base if entry is None else f"{base}{entry.id}/"


def member_client(project, role=15, active=True, workspace_active=True):
    token = uuid4().hex
    user = User.objects.create(email=f"{token}@example.test", username=token)
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=role, is_active=workspace_active)
    ProjectMember.objects.create(
        project=project,
        workspace=project.workspace,
        member=user,
        role=role,
        is_active=active,
    )
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def payload(issue, minutes=90):
    return {
        "issue_id": str(issue.id),
        "spent_on": timezone.localdate().isoformat(),
        "duration_minutes": minutes,
        "note": "Implementation",
    }


def test_create_update_delete_and_weekly_totals(session_client, project, issue, create_user):
    created = session_client.post(url(project), payload(issue), format="json")
    assert created.status_code == 201, created.data
    assert str(created.data["user_id"]) == str(create_user.id)
    entry = TimeEntry.objects.get(id=created.data["id"])
    summary = session_client.get(url(project))
    assert summary.status_code == 200
    assert summary.data["total_minutes"] == 90
    assert summary.data["daily_totals"][timezone.localdate().isoformat()] == 90
    changed = session_client.patch(url(project, entry), {"duration_minutes": 45}, format="json")
    assert changed.status_code == 200, changed.data
    assert session_client.get(url(project)).data["total_minutes"] == 45
    deleted = session_client.delete(url(project, entry))
    assert deleted.status_code == 204
    assert session_client.get(url(project)).data["results"] == []
    assert not TimeEntry.objects.filter(id=entry.id).exists()


@pytest.mark.parametrize("minutes", [0, -1, 1441, 1.5, "invalid"])
def test_invalid_duration_is_rejected(session_client, project, issue, minutes):
    response = session_client.post(url(project), payload(issue, minutes), format="json")
    assert response.status_code == 400, response.data
    assert not TimeEntry.objects.exists()


def test_future_date_and_cross_project_issue_are_rejected(session_client, project, issue):
    data = payload(issue)
    data["spent_on"] = (timezone.localdate() + timedelta(days=1)).isoformat()
    assert session_client.post(url(project), data, format="json").status_code == 400
    other_project = Project.objects.create(name="Other", identifier="OTHER", workspace=project.workspace)
    other_issue = Issue.objects.create(project=other_project, workspace=project.workspace, name="Private work")
    assert session_client.post(url(project), payload(other_issue), format="json").status_code == 400
    assert not TimeEntry.objects.exists()


def test_client_timezone_controls_today_and_current_week(session_client, project, issue, monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: datetime(2026, 11, 1, 20, tzinfo=UTC))
    data = payload(issue)
    data["spent_on"] = "2026-11-02"
    assert session_client.post(url(project), data, format="json").status_code == 400
    response = session_client.post(url(project) + "?time_zone=Asia%2FKolkata", data, format="json")
    assert response.status_code == 201, response.data
    summary = session_client.get(url(project), {"time_zone": "Asia/Kolkata"})
    assert summary.data["week_start"] == "2026-11-02"
    assert summary.data["total_minutes"] == 90
    data["spent_on"] = "2026-11-03"
    assert session_client.post(url(project) + "?time_zone=Asia%2FKolkata", data, format="json").status_code == 400


def test_invalid_client_timezone_is_rejected(session_client, project, issue):
    assert session_client.get(url(project), {"time_zone": "Invalid/Zone"}).status_code == 400
    response = session_client.post(url(project) + "?time_zone=Invalid%2FZone", payload(issue), format="json")
    assert response.status_code == 400
    assert not TimeEntry.objects.exists()


@pytest.mark.parametrize("role,active,workspace_active", [(5, True, True), (15, False, True), (15, True, False)])
def test_guest_or_inactive_member_cannot_read_or_write(project, issue, role, active, workspace_active):
    client, _ = member_client(project, role=role, active=active, workspace_active=workspace_active)
    assert client.get(url(project)).status_code == 403
    assert client.post(url(project), payload(issue), format="json").status_code == 403


def test_ownership_and_project_summary_permissions(session_client, project, issue):
    client, user = member_client(project)
    response = client.post(url(project), payload(issue), format="json")
    assert response.status_code == 201
    entry = TimeEntry.objects.get(id=response.data["id"])
    assert client.get(url(project)).data["total_minutes"] == 90
    assert session_client.get(url(project)).data["total_minutes"] == 0
    assert client.get(url(project), {"scope": "project"}).status_code == 403
    summary = session_client.get(url(project), {"scope": "project"})
    assert summary.status_code == 200
    assert summary.data["total_minutes"] == 90
    assert session_client.patch(url(project, entry), {"duration_minutes": 10}, format="json").status_code == 403
    assert session_client.delete(url(project, entry)).status_code == 403
    entry.refresh_from_db()
    assert entry.user_id == user.id
    assert entry.duration_minutes == 90


def test_week_boundaries_and_issue_filter(session_client, project, issue, create_user):
    today = timezone.localdate()
    monday = today - timedelta(days=today.weekday())
    for day, minutes in [
        (monday - timedelta(days=1), 20),
        (monday, 30),
        (monday + timedelta(days=6), 40),
        (monday + timedelta(days=7), 50),
    ]:
        TimeEntry.objects.create(project=project, issue=issue, user=create_user, spent_on=day, duration_minutes=minutes)
    other = Issue.objects.create(project=project, workspace=project.workspace, name="Other item")
    TimeEntry.objects.create(project=project, issue=other, user=create_user, spent_on=monday, duration_minutes=60)
    response = session_client.get(url(project), {"week_start": monday.isoformat(), "issue_id": str(issue.id)})
    assert response.status_code == 200
    assert response.data["total_minutes"] == 70
    assert len(response.data["results"]) == 2
    assert response.data["week_end"] == (monday + timedelta(days=6)).isoformat()


def test_wrong_workspace_and_unauthenticated_access(project, issue, create_user, session_client):
    other = Workspace.objects.create(name="Other workspace", slug="other-workspace", owner=create_user)
    wrong_url = url(project).replace(project.workspace.slug, other.slug)
    assert session_client.get(wrong_url).status_code == 404
    assert APIClient().get(url(project)).status_code in (401, 403)


def test_payload_cannot_change_owner_or_project(session_client, project, issue, create_user):
    other_client, other_user = member_client(project)
    data = {**payload(issue), "user_id": str(other_user.id), "project_id": str(uuid4())}
    response = session_client.post(url(project), data, format="json")
    assert response.status_code == 201, response.data
    entry = TimeEntry.objects.get(id=response.data["id"])
    assert entry.user_id == create_user.id
    assert entry.project_id == project.id
    assert other_client.delete(url(project, entry)).status_code == 403
