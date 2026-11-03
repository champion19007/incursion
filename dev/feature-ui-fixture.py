from datetime import date
from django.db import transaction
from plane.db.models import (
    Project,
    ProjectMember,
    ProjectBudget,
    ProjectExpense,
    ProjectCostRate,
    ProjectBoard,
    ProjectBoardCard,
    ProjectGoal,
    ProjectIdea,
    User,
)

PROJECT_ID = "842c27b1-4980-4690-85c4-d9172a906da2"
with transaction.atomic():
    original = Project.objects.get(pk="5cd1154d-fc9c-4d2d-a1f0-a5c4bc18ecde")
    user = User.objects.get(pk="d247fd7b-59f2-4bd5-8638-6c3918fb76ec")
    assert not Project.all_objects.filter(pk=PROJECT_ID).exists()
    project = Project.objects.create(
        id=PROJECT_ID,
        workspace=original.workspace,
        identifier="UIVERIFY",
        name="UI verification (temporary)",
        network=0,
        description="Temporary local UI verification records; removed after checking.",
    )
    ProjectMember.objects.create(project=project, member=user, role=20)
    ProjectBudget.objects.create(
        project=project, currency="INR", planned_amount="10000.00"
    )
    ProjectCostRate.objects.create(
        project=project,
        member=user,
        hourly_rate="500.0000",
        effective_from=date.today(),
    )
    ProjectExpense.objects.create(
        project=project,
        amount="650.00",
        spent_on=date.today(),
        category="Verification",
        description="Temporary UI test expense",
    )
    fields = [
        {
            "id": "stage",
            "name": "Stage",
            "type": "select",
            "options": ["To do", "In progress", "Done"],
        }
    ]
    board = ProjectBoard.objects.create(
        project=project,
        name="UI verification board",
        description="Temporary records for checking board and table layouts.",
        fields=fields,
    )
    ProjectBoardCard.objects.create(
        project=project,
        board=board,
        title="Check sidebar navigation",
        properties={"stage": "To do"},
    )
    ProjectBoardCard.objects.create(
        project=project,
        board=board,
        title="Check board and table views",
        properties={"stage": "In progress"},
    )
    ProjectGoal.objects.create(
        project=project,
        title="Verify project navigation",
        description="Temporary UI verification goal",
        status="active",
    )
    ProjectIdea.objects.create(
        project=project, title="Verify the idea board", status="exploring"
    )
    print("Temporary UI fixture project:", project.id, "board:", board.id)
