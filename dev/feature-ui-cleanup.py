from django.apps import apps
from django.db import transaction
from django.utils import timezone
from plane.db.models import Project

PROJECT_ID = "842c27b1-4980-4690-85c4-d9172a906da2"
with transaction.atomic():
    project = Project.all_objects.get(pk=PROJECT_ID)
    assert (
        project.name == "UI verification (temporary)"
        and project.identifier == "UIVERIFY"
    )
    stamp = timezone.now()
    for model in apps.get_app_config("db").get_models():
        names = {field.name for field in model._meta.fields}
        if {"project", "deleted_at"}.issubset(names) and hasattr(model, "all_objects"):
            field = model._meta.get_field("project")
            if not field.is_relation or field.related_model is not Project:
                continue
            model.all_objects.filter(
                project_id=PROJECT_ID, deleted_at__isnull=True
            ).update(deleted_at=stamp)
    Project.all_objects.filter(pk=PROJECT_ID, deleted_at__isnull=True).update(
        deleted_at=stamp
    )
    assert not Project.objects.filter(pk=PROJECT_ID).exists()
    print(
        "Soft-deleted the temporary verification project and its records. Original project unchanged."
    )
