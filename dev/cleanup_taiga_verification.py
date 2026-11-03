from django.db import transaction
from django.utils import timezone
from plane.db.models import (
    AgileChange,
    AgileConfiguration,
    AgileWorkItem,
    CycleIssue,
    Issue,
    IssueActivity,
    IssueVote,
)

PROJECT = "5cd1154d-fc9c-4d2d-a1f0-a5c4bc18ecde"
CONFIGURATION = "68eaed48-a23c-4330-b63d-c0eba010a440"
EXPECTED = {
    "2697b681-04a4-43e1-a2e2-8c9e881b2a2a": "[Verification] Agile story A",
    "7aec6525-5a62-4533-8e3c-6cae5d9590ae": "[Verification] Agile story B",
    "5fbd54f7-40bf-46e4-9662-565099ddb88f": "[Verification] Agile epic",
    "37b6ee08-448a-482a-a428-437d7e45504f": "[Verification] Agile child task",
}

with transaction.atomic():
    records = Issue.all_objects.filter(project_id=PROJECT, pk__in=EXPECTED)
    assert {str(row.id): row.name for row in records} == EXPECTED, (
        "Verification records differ; no cleanup performed."
    )
    config = AgileConfiguration.all_objects.get(pk=CONFIGURATION, project_id=PROJECT)
    assert config.version == 1 and [lane["id"] for lane in config.lanes] == [
        "verification_delivery"
    ]
    assert all(
        value["id"].startswith("verification_")
        for value in config.estimation_roles + config.custom_fields
    )
    stamp = timezone.now()
    removed = {}
    for model in (AgileChange, AgileWorkItem, CycleIssue, IssueActivity, IssueVote):
        removed[model.__name__] = model.objects.filter(
            project_id=PROJECT, issue_id__in=EXPECTED
        ).update(deleted_at=stamp)
    removed["Issue"] = Issue.objects.filter(project_id=PROJECT, pk__in=EXPECTED).update(
        deleted_at=stamp
    )
    removed["AgileConfiguration"] = AgileConfiguration.objects.filter(
        pk=CONFIGURATION, project_id=PROJECT
    ).update(deleted_at=stamp)
    print(
        {
            "soft_deleted": removed,
            "remaining_current_items": Issue.issue_objects.filter(
                project_id=PROJECT
            ).count(),
        }
    )
