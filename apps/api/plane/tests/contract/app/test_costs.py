from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    Issue,
    Project,
    ProjectBudget,
    ProjectExpense,
    ProjectMember,
    TimeEntry,
    User,
    WorkspaceMember,
)


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def project(workspace, create_user):
    project = Project.objects.create(name="Cost reporting", identifier="COST", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    return project


def url(project, kind="budget", pk=None):
    base = f"/api/workspaces/{project.workspace.slug}/projects/{project.id}/{kind}/"
    return base if pk is None else f"{base}{pk}/"


def budget(client, project, **updates):
    response = client.post(url(project), {"currency": "USD", "planned_amount": "1000.00", **updates}, format="json")
    assert response.status_code == 200, response.data
    return response.data


def member(project, role=15, active=True, workspace_active=True):
    token = uuid4().hex
    user = User.objects.create(username=token, email=f"{token}@example.test")
    WorkspaceMember.objects.create(workspace=project.workspace, member=user, role=role, is_active=workspace_active)
    ProjectMember.objects.create(project=project, member=user, role=role, is_active=active)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def test_effective_rates_unpriced_time_expenses_and_date_range(session_client, project, create_user):
    budget(session_client, project)
    first = timezone.localdate() - timedelta(days=10)
    for day, rate in [(first, "100"), (first + timedelta(days=2), "120")]:
        response = session_client.post(
            url(project, "cost-rates"),
            {"member_id": str(create_user.id), "hourly_rate": rate, "effective_from": day.isoformat()},
            format="json",
        )
        assert response.status_code == 201, response.data
    _, other = member(project)
    issue = Issue.objects.create(project=project, name="Costed work")
    for user, day, minutes in [
        (create_user, first + timedelta(days=1), 60),
        (create_user, first + timedelta(days=3), 30),
        (other, first + timedelta(days=1), 20),
    ]:
        TimeEntry.objects.create(project=project, issue=issue, user=user, spent_on=day, duration_minutes=minutes)
    expense = session_client.post(
        url(project, "expenses"),
        {"spent_on": timezone.localdate().isoformat(), "amount": "25.55", "description": "Equipment"},
        format="json",
    )
    assert expense.status_code == 201, expense.data
    report = session_client.get(url(project))
    assert report.status_code == 200, report.data
    assert report.data["summary"] == {
        "labor_cost": "160.00",
        "expense_cost": "25.55",
        "known_cost": "185.55",
        "remaining": "814.45",
        "minutes": 110,
        "unpriced_minutes": 20,
        "start_date": None,
        "end_date": None,
    }
    start = first + timedelta(days=2)
    selected = session_client.get(url(project), {"start_date": start.isoformat()})
    assert selected.data["summary"]["labor_cost"] == "60.00"
    assert selected.data["summary"]["unpriced_minutes"] == 0
    updated = session_client.patch(url(project, "expenses", expense.data["id"]), {"amount": "30.00"}, format="json")
    assert updated.status_code == 200
    assert session_client.get(url(project)).data["summary"]["known_cost"] == "190.00"
    assert session_client.delete(url(project, "expenses", expense.data["id"])).status_code == 204
    assert session_client.get(url(project)).data["summary"]["expense_cost"] == "0.00"


def test_decimal_rounding_zero_rates_and_removal_recalculate(session_client, project, create_user):
    budget(session_client, project)
    today = timezone.localdate()
    rate = session_client.post(
        url(project, "cost-rates"),
        {"member_id": str(create_user.id), "hourly_rate": "19.99", "effective_from": today.isoformat()},
        format="json",
    )
    issue = Issue.objects.create(project=project, name="Minutes")
    for minutes in (17, 1):
        TimeEntry.objects.create(
            project=project, issue=issue, user=create_user, spent_on=today, duration_minutes=minutes
        )
    assert session_client.get(url(project)).data["summary"]["labor_cost"] == "6.00"
    assert session_client.delete(url(project, "cost-rates", rate.data["id"])).status_code == 204
    assert session_client.get(url(project)).data["summary"]["unpriced_minutes"] == 18
    zero = session_client.post(
        url(project, "cost-rates"),
        {"member_id": str(create_user.id), "hourly_rate": "0", "effective_from": today.isoformat()},
        format="json",
    )
    assert zero.status_code == 201
    summary = session_client.get(url(project)).data["summary"]
    assert summary["labor_cost"] == "0.00" and summary["unpriced_minutes"] == 0


def test_currency_lock_and_duplicate_rate_validation(session_client, project, create_user):
    budget(session_client, project, currency="usd")
    data = {
        "member_id": str(create_user.id),
        "hourly_rate": "12.3456",
        "effective_from": timezone.localdate().isoformat(),
    }
    assert session_client.post(url(project, "cost-rates"), data, format="json").status_code == 201
    assert session_client.post(url(project, "cost-rates"), data, format="json").status_code == 400
    assert (
        session_client.post(url(project), {"currency": "EUR", "planned_amount": "1000"}, format="json").status_code
        == 400
    )
    assert ProjectBudget.objects.get(project=project).currency == "USD"
    assert (
        session_client.post(url(project), {"currency": "USD", "planned_amount": "2000"}, format="json").status_code
        == 200
    )


@pytest.mark.parametrize(
    "role,active,workspace_active", [(15, True, True), (5, True, True), (20, False, True), (20, True, False)]
)
def test_only_active_project_admins_can_view_or_change_costs(project, role, active, workspace_active):
    client, _ = member(project, role, active, workspace_active)
    for kind in ("budget", "cost-rates", "expenses"):
        assert client.get(url(project, kind)).status_code == 403
        assert client.post(url(project, kind), {}, format="json").status_code == 403


@pytest.mark.parametrize(
    "updates",
    [
        {"currency": "X"},
        {"currency": "123"},
        {"planned_amount": "-1"},
        {"planned_amount": "NaN"},
        {"planned_amount": "0.001"},
    ],
)
def test_invalid_budgets_rejected(session_client, project, updates):
    response = session_client.post(url(project), {"currency": "USD", "planned_amount": "100", **updates}, format="json")
    assert response.status_code == 400, response.data
    assert not ProjectBudget.objects.filter(project=project).exists()


@pytest.mark.parametrize(
    "updates",
    [
        {"amount": "0"},
        {"amount": "-1"},
        {"amount": "1.001"},
        {"amount": "Infinity"},
        {"spent_on": (timezone.localdate() + timedelta(days=1)).isoformat()},
        {"description": " "},
    ],
)
def test_invalid_expenses_rejected(session_client, project, updates):
    budget(session_client, project)
    response = session_client.post(
        url(project, "expenses"),
        {"spent_on": timezone.localdate().isoformat(), "amount": "5.00", "description": "Cost", **updates},
        format="json",
    )
    assert response.status_code == 400, response.data
    assert not ProjectExpense.objects.filter(project=project).exists()


def test_scope_ownership_fields_and_archived_projects(session_client, project, create_user):
    budget(session_client, project, project_id=str(uuid4()), created_by_id=str(uuid4()))
    assert ProjectBudget.objects.get(project=project).created_by_id == create_user.id
    other = Project.objects.create(name="Other", identifier="OTHER", workspace=project.workspace)
    expense = ProjectExpense.objects.create(
        project=other, spent_on=timezone.localdate(), amount=Decimal("10"), description="Private"
    )
    assert (
        session_client.patch(url(project, "expenses", expense.id), {"amount": "20"}, format="json").status_code == 404
    )
    assert session_client.delete(url(project, "expenses", expense.id)).status_code == 404
    assert APIClient().get(url(project)).status_code in (401, 403)
    assert session_client.get(url(project).replace(project.workspace.slug, "wrong-workspace")).status_code == 404
    project.archived_at = timezone.now()
    project.save()
    assert session_client.get(url(project)).status_code == 404


def test_rate_member_scope_and_currency_required(session_client, project):
    assert session_client.get(url(project)).data["budget"] is None
    assert (
        session_client.post(
            url(project, "expenses"),
            {"spent_on": timezone.localdate().isoformat(), "amount": "5", "description": "Requires currency"},
            format="json",
        ).status_code
        == 400
    )
    budget(session_client, project)
    outsider = User.objects.create(username=uuid4().hex, email="outsider-cost@example.test")
    WorkspaceMember.objects.create(workspace=project.workspace, member=outsider, role=15)
    response = session_client.post(
        url(project, "cost-rates"),
        {"member_id": str(outsider.id), "hourly_rate": "10", "effective_from": timezone.localdate().isoformat()},
        format="json",
    )
    assert response.status_code == 400, response.data


def test_expense_pagination_and_invalid_ranges(session_client, project):
    budget(session_client, project)
    today = timezone.localdate()
    for name in ("First", "Second", "Third"):
        assert (
            session_client.post(
                url(project, "expenses"),
                {"spent_on": today.isoformat(), "amount": "1", "description": name},
                format="json",
            ).status_code
            == 201
        )
    one = session_client.get(url(project, "expenses"), {"page_size": 2})
    assert len(one.data["results"]) == 2 and one.data["next_page"] == 2
    assert session_client.get(url(project, "expenses"), {"search": "Second"}).data["count"] == 1
    assert (
        session_client.get(
            url(project), {"start_date": today.isoformat(), "end_date": (today - timedelta(days=1)).isoformat()}
        ).status_code
        == 400
    )
