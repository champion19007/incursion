from functools import partial
import logging

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from plane.db.models import AgileDelivery, AgileIntegration, Issue, IssueActivity


logger = logging.getLogger(__name__)


def schedule_delivery(integration_id, issue_id, event_key, label):
    from plane.bgtasks.agile_slack_task import deliver_agile_slack

    try:
        deliver_agile_slack.delay(integration_id, issue_id, event_key, label)
    except Exception:
        logger.warning("Slack delivery remains queued; the background queue is unavailable.")


def enqueue(project_id, issue_id, event_key, label):
    for integration in AgileIntegration.objects.filter(project_id=project_id, provider="slack", is_active=True):
        AgileDelivery.objects.get_or_create(
            project_id=project_id,
            integration=integration,
            event_key=event_key,
            defaults={
                "event": "slack",
                "result": {"queued": True, "issue_id": str(issue_id), "label": label, "attempts": 0},
            },
        )
        transaction.on_commit(partial(schedule_delivery, str(integration.id), str(issue_id), event_key, label))


@receiver(post_save, sender=Issue, dispatch_uid="agile_slack_issue_created")
def issue_created(sender, instance, created, raw=False, **kwargs):
    if created and not raw and not instance.is_draft:
        enqueue(instance.project_id, instance.id, f"created:{instance.id}", "Created")


@receiver(post_save, sender=IssueActivity, dispatch_uid="agile_slack_state_changed")
def state_changed(sender, instance, created, raw=False, **kwargs):
    if created and not raw and instance.field == "state" and instance.verb != "created":
        enqueue(instance.project_id, instance.issue_id, f"state:{instance.id}", "State updated")
