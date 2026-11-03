import requests
from celery import shared_task
from django.db import transaction
from django.db.models import Q

from plane.db.models import AgileDelivery, AgileIntegration, Issue, ProjectMember, WorkspaceMember


@shared_task
@transaction.atomic
def deliver_agile_slack(integration_id, issue_id, event_key, label):
    integration = (
        AgileIntegration.objects.select_for_update(of=("self",))
        .filter(pk=integration_id, provider="slack", is_active=True, project__archived_at__isnull=True)
        .select_related("created_by")
        .first()
    )
    if not integration or not integration.created_by or not integration.created_by.is_active:
        return
    actor = integration.created_by
    if (
        not ProjectMember.objects.filter(project=integration.project, member=actor, is_active=True, role=20).exists()
        or not WorkspaceMember.objects.filter(
            workspace=integration.workspace, member=actor, is_active=True, role__gte=15
        ).exists()
    ):
        return
    issue = (
        Issue.issue_objects.filter(pk=issue_id, project=integration.project).select_related("project", "state").first()
    )
    if (
        not issue
        or AgileDelivery.objects.filter(integration=integration, event_key=event_key, result__sent=True).exists()
    ):
        return
    state = issue.state.name if issue.state else "No state"
    text = f"{issue.project.identifier}-{issue.sequence_id} · {issue.name}\n{label}: {state}"
    try:
        response = requests.post(
            integration.webhook_url,
            json={"text": text, "unfurl_links": False, "unfurl_media": False},
            timeout=5,
            allow_redirects=False,
        )
        result = {"sent": response.status_code == 200, "status": response.status_code}
    except requests.RequestException:
        result = {"sent": False, "error": "Delivery failed. Check the Slack webhook configuration."}
    previous = AgileDelivery.objects.filter(integration=integration, event_key=event_key).first()
    result.update(
        {
            "issue_id": str(issue_id),
            "label": label,
            "attempts": (previous.result.get("attempts", 0) if previous else 0) + 1,
        }
    )
    AgileDelivery.objects.update_or_create(
        project=integration.project,
        integration=integration,
        event_key=event_key,
        defaults={"event": "slack", "result": result},
    )


@shared_task
def retry_agile_slack():
    pending = (
        AgileDelivery.objects.filter(integration__provider="slack", integration__is_active=True, result__attempts__lt=5)
        .filter(Q(result__queued=True) | Q(result__sent=False))
        .order_by("created_at")[:500]
    )
    for row in pending:
        if row.result.get("issue_id"):
            deliver_agile_slack.delay(
                str(row.integration_id),
                row.result["issue_id"],
                row.event_key,
                row.result.get("label", "Work item updated"),
            )
