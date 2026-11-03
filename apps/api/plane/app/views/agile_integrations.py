import hashlib
import hmac
import json
import re
import secrets
from urllib.parse import urlsplit

from django.db import connection, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.html import escape
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from plane.app.views.planning import ProjectPlanningEndpoint
from plane.db.models import (
    AgileChange,
    AgileDelivery,
    AgileIntegration,
    AgileWorkItem,
    Issue,
    IssueActivity,
    IssueComment,
    IssueLink,
    Project,
    ProjectMember,
    State,
    WorkspaceMember,
)
from plane.utils.uuid import convert_uuid_to_integer


class IntegrationInput(serializers.Serializer):
    provider = serializers.ChoiceField(choices=("github", "gitlab", "bitbucket", "slack"))
    repository = serializers.RegexField(r"^[\w.\-/]{1,255}$", required=False)
    webhook_url = serializers.URLField(max_length=1000, required=False)

    def validate(self, data):
        if data["provider"] == "slack":
            parts = urlsplit(data.get("webhook_url", ""))
            if (
                parts.scheme != "https"
                or parts.hostname != "hooks.slack.com"
                or parts.port not in (None, 443)
                or parts.username
                or parts.password
                or not parts.path.startswith("/services/")
            ):
                raise serializers.ValidationError(
                    "Choose an HTTPS Slack incoming webhook at hooks.slack.com/services/."
                )
        elif not data.get("repository") or data.get("webhook_url"):
            raise serializers.ValidationError("Enter the exact provider repository path, such as owner/repository.")
        return data


class AgileIntegrationsEndpoint(ProjectPlanningEndpoint):
    def admin_context(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        if context["membership"].role < 20:
            raise PermissionDenied("Only administrators can configure provider connections.")
        return context

    def get(self, request, slug, project_id):
        context = self.admin_context(request, slug, project_id)
        return Response(
            [
                {
                    "id": str(row.id),
                    "provider": row.provider,
                    "repository": row.repository,
                    "is_active": row.is_active,
                    "receiver_path": f"/api/agile-hooks/{row.id}/" if row.provider != "slack" else None,
                    "deliveries": list(
                        row.deliveries.order_by("-created_at").values("event", "result", "created_at")[:10]
                    ),
                }
                for row in AgileIntegration.objects.filter(project=context["project"])
                .prefetch_related("deliveries")
                .order_by("created_at")
            ]
        )

    def post(self, request, slug, project_id):
        context = self.admin_context(request, slug, project_id)
        validator = IntegrationInput(data=request.data)
        validator.is_valid(raise_exception=True)
        if AgileIntegration.objects.filter(project=context["project"]).count() >= 20:
            raise serializers.ValidationError("At most 20 provider connections per project.")
        row = AgileIntegration(
            project=context["project"],
            secret=secrets.token_hex(32),
            created_by=request.user,
            **validator.validated_data,
        )
        row.save(disable_auto_set_user=True)
        return Response(
            {
                "id": str(row.id),
                "secret": row.secret if row.provider != "slack" else None,
                "receiver_path": f"/api/agile-hooks/{row.id}/" if row.provider != "slack" else None,
            },
            status=201,
        )

    def delete(self, request, slug, project_id):
        context = self.admin_context(request, slug, project_id)
        pk = serializers.UUIDField().run_validation(request.data.get("id"))
        get_object_or_404(AgileIntegration, pk=pk, project=context["project"]).delete()
        return Response(status=204)


def normalize(integration, payload, headers):
    provider = integration.provider
    if provider == "github":
        repository, event = payload.get("repository", {}).get("full_name"), headers.get("X-Github-Event", "")
        issue, comment = payload.get("issue"), payload.get("comment")
        commits = payload.get("commits", []) if event == "push" else []
        kind = (
            "comment"
            if event == "issue_comment"
            else "issue"
            if event == "issues"
            else "push"
            if event == "push"
            else "ignored"
        )
        if issue:
            issue = {
                "key": str(issue.get("id", "")),
                "name": issue.get("title"),
                "body": issue.get("body") or "",
                "closed": issue.get("state") == "closed",
                "url": issue.get("html_url"),
            }
        comment = {"key": str(comment.get("id", "")), "body": comment.get("body", "")} if comment else None
    elif provider == "gitlab":
        repository, event = payload.get("project", {}).get("path_with_namespace"), payload.get("object_kind", "")
        kind = (
            "comment" if event == "note" else "issue" if event == "issue" else "push" if event == "push" else "ignored"
        )
        raw = payload.get("issue") if event == "note" else payload.get("object_attributes")
        issue = (
            {
                "key": str(raw.get("id", "")),
                "name": raw.get("title"),
                "body": raw.get("description") or "",
                "closed": raw.get("state") == "closed",
                "url": raw.get("url"),
            }
            if raw
            else None
        )
        note = payload.get("object_attributes", {})
        comment = {"key": str(note.get("id", "")), "body": note.get("note", "")} if event == "note" else None
        commits = payload.get("commits", []) if event == "push" else []
    else:
        repository, event = payload.get("repository", {}).get("full_name"), headers.get("X-Event-Key", "")
        kind = (
            "comment"
            if event == "issue:comment_created"
            else "issue"
            if event in ("issue:created", "issue:updated")
            else "push"
            if event == "repo:push"
            else "ignored"
        )
        raw, note = payload.get("issue"), payload.get("comment")
        issue = (
            {
                "key": str(raw.get("id", "")),
                "name": raw.get("title"),
                "body": raw.get("content", {}).get("raw", ""),
                "closed": raw.get("state") in ("resolved", "closed"),
                "url": raw.get("links", {}).get("html", {}).get("href"),
            }
            if raw
            else None
        )
        comment = {"key": str(note.get("id", "")), "body": note.get("content", {}).get("raw", "")} if note else None
        commits = (
            [commit for change in payload.get("push", {}).get("changes", []) for commit in change.get("commits", [])]
            if kind == "push"
            else []
        )
        commits = [
            {
                "id": commit.get("hash"),
                "message": commit.get("message", ""),
                "url": commit.get("links", {}).get("html", {}).get("href"),
            }
            for commit in commits
        ]
    if repository != integration.repository:
        raise PermissionDenied("The delivery repository does not match this connection.")
    return kind, issue, comment, commits


def apply_commit_commands(integration, actor, commands):
    """Move referenced work to the state whose slug a commit named, honouring classification workflows."""
    if not commands:
        return 0, []
    from plane.app.views.agile import configuration, visible_items
    from plane.app.views.agile_operations import capture

    project = integration.project
    states = {state.slug: state for state in State.objects.filter(project=project).exclude(group="triage")}
    workflows = configuration(project).workflows
    items = visible_items(project).select_for_update(of=("self",)).filter(sequence_id__in=commands)
    found = {item.sequence_id: item for item in items.select_related("state")}
    moved, skipped = 0, []
    for sequence, (slug, commit_id) in sorted(commands.items()):
        reference = f"{project.identifier}-{sequence}"
        item, state = found.get(sequence), states.get(slug)
        if item is None or state is None:
            reason = "unknown item" if item is None else "unknown state"
            skipped.append({"reference": reference, "state": slug, "reason": reason})
            continue
        meta = AgileWorkItem.objects.filter(issue=item).first() or AgileWorkItem(
            project=project, issue=item, kind="task" if item.parent_id else "story", version=0, created_by=actor
        )
        if workflows.get(meta.kind) and str(state.id) not in workflows[meta.kind]:
            skipped.append({"reference": reference, "state": slug, "reason": "outside workflow"})
            continue
        if item.state_id == state.id:
            continue
        IssueActivity.objects.create(
            project=project,
            issue=item,
            actor=actor,
            verb="updated",
            field="state",
            old_value=item.state.name if item.state else None,
            old_identifier=item.state_id,
            new_value=state.name,
            new_identifier=state.id,
            epoch=timezone.now().timestamp(),
            comment=f"Moved by {integration.provider} commit {commit_id}.".replace(" .", "."),
        )
        AgileChange.objects.create(
            project=project,
            issue=item,
            version=meta.version + 1,
            changes={"state": {"before": item.state.name if item.state else None, "after": state.name}},
            created_by=actor,
        )
        item.state = state
        item.completed_at = timezone.now() if state.group == "completed" else None
        item.save(disable_auto_set_user=True)
        meta.version += 1
        meta.updated_by = actor
        meta.save(disable_auto_set_user=True)
        moved += 1
    if moved:
        capture(project)
    return moved, skipped


class AgileProviderReceiver(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request, pk):
        integration = get_object_or_404(
            AgileIntegration.objects.select_for_update(of=("self",)).select_related("project", "created_by"),
            pk=pk,
            is_active=True,
            project__archived_at__isnull=True,
        )
        if integration.provider == "slack":
            raise PermissionDenied("This is an outbound connection.")
        body = request.body
        if len(body) > 1_000_000:
            raise serializers.ValidationError("Webhook payloads must be at most 1 MB.")
        if integration.provider == "gitlab":
            valid = hmac.compare_digest(request.headers.get("X-Gitlab-Token", ""), integration.secret)
        else:
            header = "X-Hub-Signature-256" if integration.provider == "github" else "X-Hub-Signature"
            signature = "sha256=" + hmac.new(integration.secret.encode(), body, hashlib.sha256).hexdigest()
            valid = hmac.compare_digest(request.headers.get(header, ""), signature)
        if not valid:
            raise PermissionDenied("Invalid webhook signature.")
        actor = integration.created_by
        if (
            not actor
            or not actor.is_active
            or not ProjectMember.objects.filter(
                project=integration.project, member=actor, role=20, is_active=True
            ).exists()
            or not WorkspaceMember.objects.filter(
                workspace=integration.workspace, member=actor, is_active=True, role__gte=15
            ).exists()
        ):
            raise PermissionDenied("The connection owner is no longer an active project administrator.")
        try:
            payload = json.loads(body)
            kind, issue_data, comment_data, commits = normalize(integration, payload, request.headers)
        except (ValueError, TypeError, AttributeError, KeyError):
            raise serializers.ValidationError("Invalid provider event payload.")
        event_key = hashlib.sha256(body).hexdigest()
        previous = AgileDelivery.objects.filter(integration=integration, event_key=event_key).first()
        if previous:
            return Response({"duplicate": True, **previous.result})
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [convert_uuid_to_integer(integration.project_id)])
        Project.objects.select_for_update().get(pk=integration.project_id)
        source = f"agile-{integration.provider}"
        changed, skipped = 0, []
        if kind in ("issue", "comment") and issue_data:
            external_id = f"{integration.id}:{issue_data['key']}"
            if not issue_data["key"]:
                raise serializers.ValidationError("Missing provider issue identifier.")
            item = Issue.issue_objects.filter(
                project=integration.project, external_source=source, external_id=external_id
            ).first()
            if kind == "issue":
                title = serializers.CharField(max_length=255).run_validation(issue_data["name"])
                description = serializers.CharField(max_length=100000, allow_blank=True).run_validation(
                    issue_data["body"]
                )
                state = State.objects.filter(
                    project=integration.project, group="completed" if issue_data["closed"] else "unstarted"
                ).first()
                if not state:
                    state, _ = State.objects.get_or_create(
                        project=integration.project,
                        name="Provider done" if issue_data["closed"] else "Provider open",
                        defaults={"group": "completed" if issue_data["closed"] else "unstarted", "color": "#0088aa"},
                    )
                created = item is None
                old_state = item.state if item else None
                item = item or Issue(project=integration.project, external_source=source, external_id=external_id)
                item.name, item.description_html, item.state, item.created_by = (
                    title,
                    "<p>" + escape(description).replace("\n", "<br>") + "</p>",
                    state,
                    actor if created else item.created_by,
                )
                item.save(disable_auto_set_user=True)
                AgileWorkItem.objects.get_or_create(project=integration.project, issue=item, defaults={"kind": "issue"})
                if created or not old_state or old_state.id != state.id:
                    IssueActivity.objects.create(
                        project=integration.project,
                        issue=item,
                        actor=actor,
                        verb="created" if created else "updated",
                        field="state",
                        old_value=old_state.name if old_state else None,
                        new_value=state.name,
                        old_identifier=old_state.id if old_state else None,
                        new_identifier=state.id,
                        epoch=timezone.now().timestamp(),
                        comment=f"Synced from {integration.provider}.",
                    )
                url = issue_data.get("url")
                if url:
                    url = serializers.URLField(max_length=2000).run_validation(url)
                    IssueLink.objects.get_or_create(
                        project=integration.project,
                        issue=item,
                        url=url,
                        defaults={"title": f"{integration.provider} issue"},
                    )
                changed = 1
            elif item and comment_data:
                content = serializers.CharField(max_length=50000).run_validation(comment_data.get("body"))
                IssueComment.objects.get_or_create(
                    project=integration.project,
                    issue=item,
                    external_source=source,
                    external_id=f"{integration.id}:{comment_data['key']}",
                    defaults={
                        "actor": actor,
                        "comment_html": f"<p>From {integration.provider}</p><p>{escape(content)}</p>",
                    },
                )
                changed = 1
        elif kind == "push":
            if not isinstance(commits, list) or len(commits) > 100:
                raise serializers.ValidationError("At most 100 commits per webhook delivery.")
            commands = {}
            for commit in commits:
                message = serializers.CharField(max_length=10000).run_validation(commit.get("message", ""))
                url = serializers.URLField(max_length=2000).run_validation(commit.get("url"))
                refs = {
                    int(value)
                    for value in re.findall(
                        rf"\b{re.escape(integration.project.identifier)}-(\d+)\b", message, flags=re.I
                    )
                }
                for item in Issue.issue_objects.filter(project=integration.project, sequence_id__in=refs):
                    _, created = IssueLink.objects.get_or_create(
                        project=integration.project,
                        issue=item,
                        url=url,
                        defaults={"title": message.splitlines()[0][:255]},
                    )
                    changed += created
                # Taiga-style status commands, e.g. "QA-12 #in-progress"; a later commit in the push wins.
                for sequence, slug in re.findall(
                    rf"\b{re.escape(integration.project.identifier)}-(\d+)\s+#([a-z0-9][\w-]*)", message, flags=re.I
                ):
                    commands[int(sequence)] = (slug.lower(), str(commit.get("id") or "")[:12])
            moved, skipped = apply_commit_commands(integration, actor, commands)
            changed += moved
        result = {"processed": kind != "ignored", "changed": changed}
        if kind == "push" and skipped:
            result["skipped_commands"] = skipped
        AgileDelivery.objects.create(
            project=integration.project, integration=integration, event_key=event_key, event=kind, result=result
        )
        return Response(result)
