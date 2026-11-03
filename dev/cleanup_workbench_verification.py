from django.db import transaction
from django.utils import timezone
from plane.db.models import (
    AgileChange,
    AgileConfiguration,
    AgileWorkItem,
    CycleIssue,
    Issue,
    IssueActivity,
    Project,
)
from plane.app.views.agile_operations import capture

project_id = "5cd1154d-fc9c-4d2d-a1f0-a5c4bc18ecde"
expected = {
    "3ef8deee-6566-4b48-a567-4de6ea22b276": "Workbench verification · board movement",
    "2ce662a6-bd6e-45b6-b992-72cab458a4ce": "Workbench verification · estimates",
}
with transaction.atomic():
    rows = list(Issue.all_objects.filter(project_id=project_id, pk__in=expected))
    assert len(rows) == 2 and all(expected[str(row.id)] == row.name for row in rows)
    config = AgileConfiguration.all_objects.get(
        pk="eb1cf661-a7f2-4f34-9beb-bc7410167911", project_id=project_id
    )
    assert {lane["id"] for lane in config.lanes} == {"verify_delivery", "verify_review"}
    stamp = timezone.now()
    for model in (AgileChange, AgileWorkItem, CycleIssue, IssueActivity):
        model.all_objects.filter(
            project_id=project_id, issue_id__in=expected, deleted_at__isnull=True
        ).update(deleted_at=stamp)
    Issue.all_objects.filter(
        project_id=project_id, pk__in=expected, deleted_at__isnull=True
    ).update(deleted_at=stamp)
    AgileConfiguration.all_objects.filter(pk=config.pk, deleted_at__isnull=True).update(
        deleted_at=stamp
    )
    capture(Project.objects.get(pk=project_id))
    print(
        "Removed two labelled verification records and their temporary configuration."
    )
