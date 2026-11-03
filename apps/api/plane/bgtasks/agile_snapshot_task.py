from celery import shared_task
from django.utils import timezone

from plane.app.views.agile_operations import capture
from plane.db.models import AgileConfiguration, Project


@shared_task
def record_agile_snapshots():
    for project in Project.objects.filter(
        pk__in=AgileConfiguration.objects.values("project_id"), archived_at__isnull=True
    ).iterator():
        with timezone.override(project.timezone):
            capture(project)
