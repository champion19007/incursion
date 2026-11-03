from datetime import date
from django.db import transaction
from plane.db.models import Project, Issue, TimeEntry, User

with transaction.atomic():
    project = Project.objects.get(
        pk="842c27b1-4980-4690-85c4-d9172a906da2", identifier="UIVERIFY"
    )
    user = User.objects.get(pk="d247fd7b-59f2-4bd5-8638-6c3918fb76ec")
    assert not Issue.objects.filter(
        project=project, name="Temporary timesheet verification"
    ).exists()
    issue = Issue.objects.create(
        project=project, name="Temporary timesheet verification"
    )
    TimeEntry.objects.create(
        project=project,
        issue=issue,
        user=user,
        spent_on=date.today(),
        duration_minutes=15,
        note="Temporary UI verification",
    )
    print("Created one isolated timesheet verification entry.")
