from uuid import uuid4

import pytest
from rest_framework.test import APIClient

from plane.db.models import Project, ProjectGoal, ProjectGoalMetric, ProjectMember, User, WorkspaceMember


pytestmark = [pytest.mark.contract, pytest.mark.django_db]


@pytest.fixture
def goal(workspace, create_user):
    project = Project.objects.create(name="Measured goals", identifier="MEASURE", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    goal = ProjectGoal(project=project, title="Improve outcomes", created_by=create_user)
    goal.save(disable_auto_set_user=True)
    return goal


def url(goal, pk=None):
    base = f"/api/workspaces/{goal.workspace.slug}/projects/{goal.project_id}/goals/{goal.id}/metrics/"
    return base if pk is None else f"{base}{pk}/"


def member(goal, role=15, active=True):
    token = uuid4().hex
    user = User.objects.create(username=token, email=f"{token}@example.test")
    WorkspaceMember.objects.create(workspace=goal.workspace, member=user, role=role, is_active=active)
    ProjectMember.objects.create(project=goal.project, member=user, role=role, is_active=active)
    client = APIClient()
    client.force_authenticate(user=user)
    return client, user


def payload(**updates):
    return {
        "name": "Activation",
        "unit": "%",
        "start_value": "10",
        "target_value": "50",
        "current_value": "20",
        **updates,
    }


def test_metric_lifecycle_decimal_precision_and_goal_separation(session_client, goal):
    created = session_client.post(url(goal), payload(current_value="20.0001"), format="json")
    assert created.status_code == 201, created.data
    assert created.data["current_value"] == "20.0001"
    assert created.data["progress_percent"] == 25
    metric_id = created.data["id"]
    assert len(session_client.get(url(goal)).data) == 1
    changed = session_client.patch(url(goal, metric_id), {"current_value": "40"}, format="json")
    assert changed.status_code == 200 and changed.data["progress_percent"] == 75
    goal.refresh_from_db()
    assert goal.status == "planned"
    assert session_client.delete(url(goal, metric_id)).status_code == 204
    assert session_client.get(url(goal)).data == []
    assert ProjectGoalMetric.all_objects.get(id=metric_id).deleted_at is not None


@pytest.mark.parametrize(
    "start,target,current,progress",
    [(100, 20, 60, 50), (100, 20, 120, 0), (100, 20, 0, 100), (0, 100, -10, 0), (0, 100, 120, 100)],
)
def test_increasing_and_decreasing_progress_is_bounded(session_client, goal, start, target, current, progress):
    response = session_client.post(
        url(goal), payload(start_value=str(start), target_value=str(target), current_value=str(current)), format="json"
    )
    assert response.status_code == 201, response.data
    assert response.data["progress_percent"] == progress


@pytest.mark.parametrize(
    "values",
    [
        {"target_value": "10"},
        {"name": " "},
        {"current_value": "NaN"},
        {"current_value": "Infinity"},
        {"current_value": "1000000000001"},
        {"current_value": "0.00001"},
    ],
)
def test_invalid_metrics_rejected(session_client, goal, values):
    response = session_client.post(url(goal), payload(**values), format="json")
    assert response.status_code == 400, response.data
    assert not ProjectGoalMetric.objects.filter(goal=goal).exists()


def test_patch_cannot_make_target_equal_start(session_client, goal):
    created = session_client.post(url(goal), payload(), format="json")
    assert session_client.patch(url(goal, created.data["id"]), {"start_value": "50"}, format="json").status_code == 400
    assert session_client.get(url(goal)).data[0]["progress_percent"] == 25


def test_only_goal_owner_and_admin_can_change_metrics(session_client, goal):
    client, _ = member(goal)
    created = session_client.post(url(goal), payload(), format="json")
    assert client.get(url(goal)).status_code == 200
    assert client.post(url(goal), payload(), format="json").status_code == 403
    assert client.patch(url(goal, created.data["id"]), {"current_value": "30"}, format="json").status_code == 403
    assert client.delete(url(goal, created.data["id"])).status_code == 403
    owner, user = member(goal)
    goal.created_by = user
    goal.save(disable_auto_set_user=True)
    assert owner.patch(url(goal, created.data["id"]), {"current_value": "30"}, format="json").status_code == 200


@pytest.mark.parametrize("role,active", [(5, True), (15, False)])
def test_guest_and_inactive_access_denied(goal, role, active):
    client, _ = member(goal, role, active)
    assert client.get(url(goal)).status_code == 403
    assert client.post(url(goal), payload(), format="json").status_code == 403


def test_goal_and_project_scoping_archival_and_owner_payload(session_client, goal, create_user):
    created = session_client.post(
        url(goal),
        {**payload(), "goal_id": str(uuid4()), "project_id": str(uuid4()), "created_by_id": str(uuid4())},
        format="json",
    )
    assert created.status_code == 201
    metric = ProjectGoalMetric.objects.get(id=created.data["id"])
    assert metric.goal_id == goal.id and metric.project_id == goal.project_id and metric.created_by_id == create_user.id
    other = ProjectGoal.objects.create(project=goal.project, title="Other goal")
    assert session_client.patch(url(other, metric.id), {"current_value": "30"}, format="json").status_code == 404
    goal.status = "archived"
    goal.save()
    assert session_client.get(url(goal)).status_code == 200
    assert session_client.patch(url(goal, metric.id), {"current_value": "30"}, format="json").status_code == 400
    assert APIClient().get(url(goal)).status_code in (401, 403)


def test_twenty_key_result_limit(session_client, goal):
    ProjectGoalMetric.objects.bulk_create(
        [
            ProjectGoalMetric(
                project=goal.project, workspace=goal.workspace, goal=goal, name=f"Measure {index}", target_value=100
            )
            for index in range(20)
        ]
    )
    assert session_client.post(url(goal), payload(), format="json").status_code == 400
    assert len(session_client.get(url(goal)).data) == 20
