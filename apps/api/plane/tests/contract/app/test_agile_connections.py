import hashlib
import hmac
import json
from types import SimpleNamespace

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from plane.db.models import (
    AgileChange,
    AgileDelivery,
    AgileIntegration,
    AgileWorkItem,
    Cycle,
    CycleIssue,
    Issue,
    IssueActivity,
    IssueComment,
    IssueLink,
    IssueSequence,
    Project,
    ProjectMember,
    State,
    TimeEntry,
)
from plane.tests.contract.app.test_agile import config, create, path
from plane.tests.contract.app.test_planning import member

pytestmark = [pytest.mark.contract, pytest.mark.django_db]


def connection(client, project, provider="github"):
    response = client.post(
        path(project, "integrations/"), {"provider": provider, "repository": "team/repo"}, format="json"
    )
    assert response.status_code == 201, response.data
    return response.data


def send(connection, payload, provider="github", event="issues", secret=None):
    body = json.dumps(payload).encode()
    secret = secret or connection["secret"]
    signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    headers = {
        "github": {"HTTP_X_HUB_SIGNATURE_256": signature, "HTTP_X_GITHUB_EVENT": event},
        "gitlab": {"HTTP_X_GITLAB_TOKEN": secret},
        "bitbucket": {"HTTP_X_HUB_SIGNATURE": signature, "HTTP_X_EVENT_KEY": event},
    }[provider]
    return APIClient().post(f"/api/agile-hooks/{connection['id']}/", body, content_type="application/json", **headers)


def test_github_issues_comments_replay_and_signature_validation(session_client, project):
    linked = connection(session_client, project)
    payload = {
        "repository": {"full_name": "team/repo"},
        "issue": {
            "id": 42,
            "title": "Provider bug",
            "body": "<script>untrusted</script>",
            "state": "open",
            "html_url": "https://github.com/team/repo/issues/1",
        },
    }
    assert send(linked, payload, secret="wrong").status_code == 403
    assert Issue.objects.filter(project=project).count() == 0
    result = send(linked, payload)
    assert result.status_code == 200, result.data
    assert result.data["changed"] == 1
    item = Issue.objects.get(project=project)
    assert "&lt;script&gt;" in item.description_html
    assert send(linked, payload).data["duplicate"] is True
    assert Issue.objects.filter(project=project).count() == 1
    payload["comment"] = {"id": 51, "body": "A comment from source"}
    assert send(linked, payload, event="issue_comment").status_code == 200
    assert IssueComment.objects.filter(issue=item).count() == 1
    payload.pop("comment")
    payload["issue"]["state"] = "closed"
    assert send(linked, payload).status_code == 200
    item.refresh_from_db()
    assert item.state.group == "completed"
    assert item.completed_at is not None
    listed = session_client.get(path(project, "integrations/"))
    assert listed.status_code == 200
    assert "secret" not in listed.data[0]
    assert linked["secret"] not in str(listed.data)


@pytest.mark.parametrize("provider", ["github", "gitlab", "bitbucket"])
def test_provider_push_links_only_matching_project_and_is_idempotent(session_client, project, provider):
    linked = connection(session_client, project, provider)
    item = create(session_client, project)[0]
    commit = {"id": "abc", "message": f"Fix {item['identifier']}", "url": "https://example.com/commit/abc"}
    if provider == "github":
        payload, event = {"repository": {"full_name": "team/repo"}, "commits": [commit]}, "push"
    elif provider == "gitlab":
        payload, event = (
            {"project": {"path_with_namespace": "team/repo"}, "object_kind": "push", "commits": [commit]},
            "push",
        )
    else:
        payload, event = (
            {
                "repository": {"full_name": "team/repo"},
                "push": {
                    "changes": [
                        {
                            "commits": [
                                {
                                    "hash": "abc",
                                    "message": commit["message"],
                                    "links": {"html": {"href": commit["url"]}},
                                }
                            ]
                        }
                    ]
                },
            },
            "repo:push",
        )
    result = send(linked, payload, provider, event)
    assert result.status_code == 200, result.data
    assert result.data["changed"] == 1
    assert IssueLink.objects.get(issue_id=item["id"]).url == commit["url"]
    assert send(linked, payload, provider, event).data["duplicate"] is True
    assert IssueLink.objects.filter(issue_id=item["id"]).count() == 1


def push(linked, *messages):
    commits = [
        {"id": f"c{index}abcdef1234", "message": message, "url": f"https://example.com/commit/{index}"}
        for index, message in enumerate(messages)
    ]
    return send(linked, {"repository": {"full_name": "team/repo"}, "commits": commits}, event="push")


def test_commit_status_commands_move_work_like_taiga(session_client, project):
    linked = connection(session_client, project)
    started = State.objects.create(project=project, name="In Progress", group="started")
    done = State.objects.create(project=project, name="Done", group="completed")
    first, second = create(session_client, project, ["Build login", "Write docs"])
    version = AgileWorkItem.objects.get(issue_id=first["id"]).version
    changes_before = AgileChange.objects.filter(issue_id=first["id"]).count()
    result = push(
        linked,
        f"Start {first['identifier']} #in-progress and {second['identifier']} #in-progress",
        f"Finish {first['identifier']} #DONE",
    )
    assert result.status_code == 200, result.data
    item, other = Issue.objects.get(pk=first["id"]), Issue.objects.get(pk=second["id"])
    assert item.state_id == done.id and item.completed_at is not None
    assert other.state_id == started.id and other.completed_at is None
    assert AgileWorkItem.objects.get(issue=item).version == version + 1
    assert AgileChange.objects.filter(issue=item).count() == changes_before + 1
    latest = AgileChange.objects.filter(issue=item).latest("version")
    assert latest.version == version + 1
    assert latest.changes["state"] == {"before": "Backlog", "after": "Done"}
    activity = IssueActivity.objects.filter(issue=item, field="state").latest("created_at")
    assert activity.comment == "Moved by github commit c1abcdef1234."
    assert activity.new_identifier == done.id
    assert "skipped_commands" not in result.data


def test_commit_commands_skip_unknown_triage_and_foreign_references(session_client, project):
    linked = connection(session_client, project)
    State.objects.create(project=project, name="Done", group="completed")
    State.objects.create(project=project, name="Needs triage", group="triage")
    backlog = State.objects.get(project=project, name="Backlog")
    triaged, unknown = create(session_client, project, ["Triage me", "Unknown state"])
    other = Project.objects.create(name="Other", identifier="OT", workspace=project.workspace)
    result = push(
        linked,
        f"{triaged['identifier']} #needs-triage",
        f"{unknown['identifier']} #no-such-state",
        f"{project.identifier}-999 #done",
        "OT-1 #done",
    )
    assert result.status_code == 200, result.data
    assert {(s["reference"], s["reason"]) for s in result.data["skipped_commands"]} == {
        (triaged["identifier"], "unknown state"),
        (unknown["identifier"], "unknown state"),
        (f"{project.identifier}-999", "unknown item"),
    }
    assert set(Issue.objects.filter(project=project).values_list("state_id", flat=True)) == {backlog.id}
    assert not Issue.objects.filter(project=other).exists()
    assert not AgileChange.objects.filter(project=project).exists()


def test_commit_command_respects_workflow(session_client, project):
    linked = connection(session_client, project)
    State.objects.create(project=project, name="Done", group="completed")
    backlog = State.objects.get(project=project, name="Backlog")
    item = create(session_client, project)[0]
    config(session_client, project, workflows={"story": [str(backlog.id)]})
    result = push(linked, f"{item['identifier']} #done")
    assert result.data["skipped_commands"] == [
        {"reference": item["identifier"], "state": "done", "reason": "outside workflow"}
    ]
    assert Issue.objects.get(pk=item["id"]).state_id == backlog.id


def test_repository_and_connection_owner_are_rechecked(session_client, project):
    linked = connection(session_client, project)
    payload = {"repository": {"full_name": "other/private"}, "commits": []}
    assert send(linked, payload, event="push").status_code == 403
    payload["repository"]["full_name"] = "team/repo"
    owner = AgileIntegration.objects.get(pk=linked["id"]).created_by
    ProjectMember.objects.filter(project=project, member=owner).update(is_active=False)
    assert send(linked, payload, event="push").status_code == 403


def test_slack_url_validation_and_delivery_without_external_network(session_client, project, mocker):
    endpoint = path(project, "integrations/")
    for bad in (
        "http://localhost/hook",
        "https://evil.example/services/x",
        "https://hooks.slack.com@evil.example/services/x",
    ):
        assert (
            session_client.post(endpoint, {"provider": "slack", "webhook_url": bad}, format="json").status_code == 400
        )
    connected = session_client.post(
        endpoint,
        {"provider": "slack", "webhook_url": "https://hooks.slack.com/services/test/local/only"},
        format="json",
    )
    assert connected.status_code == 201, connected.data
    assert connected.data["secret"] is None
    item = create(session_client, project)[0]
    post = mocker.patch("plane.bgtasks.agile_slack_task.requests.post", return_value=SimpleNamespace(status_code=200))
    from plane.bgtasks.agile_slack_task import deliver_agile_slack

    deliver_agile_slack(connected.data["id"], item["id"], "test-event", "Created")
    assert post.call_count == 1
    assert post.call_args.kwargs["allow_redirects"] is False
    assert post.call_args.kwargs["timeout"] == 5
    deliver_agile_slack(connected.data["id"], item["id"], "test-event", "Created")
    assert post.call_count == 1
    assert AgileDelivery.objects.get(event_key="test-event").result["sent"] is True


def test_members_cannot_configure_connections(session_client, project):
    client, _ = member(project)
    assert client.get(path(project, "integrations/")).status_code == 403
    assert (
        client.post(
            path(project, "integrations/"), {"provider": "github", "repository": "team/repo"}, format="json"
        ).status_code
        == 403
    )


def test_transfer_keeps_records_children_comments_and_reserves_old_references(
    session_client, project, workspace, create_user
):
    target = Project.objects.create(name="Destination", identifier="DEST", workspace=workspace)
    ProjectMember.objects.create(project=target, member=create_user, role=20)
    State.objects.create(project=target, name="Backlog", group="backlog", default=True)
    story = create(session_client, project)[0]
    task = create(session_client, project, ["Child task"], "task", story["id"])[0]
    IssueComment.objects.create(
        project=project, issue_id=story["id"], actor=create_user, comment_html="<p>Keep comment</p>"
    )
    cycle = Cycle.objects.create(project=project, name="Original sprint", owned_by=create_user)
    CycleIssue.objects.create(project=project, cycle=cycle, issue_id=story["id"])
    endpoint = path(project, f"items/{story['id']}/transfer/")
    targets = session_client.get(endpoint)
    assert targets.status_code == 200, targets.data
    assert targets.data[0]["id"] == str(target.id)
    result = session_client.post(
        endpoint, {"project_id": str(target.id), "updated_at": story["updated_at"]}, format="json"
    )
    assert result.status_code == 200, result.data
    assert result.data["transferred"] == 2
    moved = Issue.objects.get(pk=story["id"])
    assert moved.project_id == target.id
    assert Issue.objects.get(pk=task["id"]).parent_id == moved.id
    assert IssueComment.objects.get(issue=moved).project_id == target.id
    assert not CycleIssue.objects.filter(issue=moved).exists()
    assert IssueSequence.objects.filter(project=project, issue__isnull=True, deleted=True).count() == 2
    assert IssueSequence.objects.filter(project=target, issue_id__in=[story["id"], task["id"]]).count() == 2
    assert session_client.get(path(project)).data["count"] == 0
    assert session_client.get(path(target)).data["count"] == 2


def test_transfer_rejects_non_admin_target_and_logged_time_without_partial_changes(
    session_client, project, workspace, create_user
):
    target = Project.objects.create(name="Destination", identifier="DEST", workspace=workspace)
    membership = ProjectMember.objects.create(project=target, member=create_user, role=15)
    item = create(session_client, project)[0]
    endpoint = path(project, f"items/{item['id']}/transfer/")
    data = {"project_id": str(target.id), "updated_at": item["updated_at"]}
    assert session_client.post(endpoint, data, format="json").status_code == 403
    membership.role = 20
    membership.save()
    TimeEntry.objects.create(
        project=project, issue_id=item["id"], user=create_user, spent_on=timezone.localdate(), duration_minutes=60
    )
    result = session_client.post(endpoint, data, format="json")
    assert result.status_code == 400, result.data
    assert Issue.objects.get(pk=item["id"]).project_id == project.id
    assert not TimeEntry.objects.filter(project=target).exists()
