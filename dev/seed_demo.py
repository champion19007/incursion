"""Seed an explicitly labelled local demo through manage.py shell."""

import os
from pathlib import Path
import secrets
from uuid import uuid4

from django.conf import settings
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone

from plane.db.models import (
    DEFAULT_STATES,
    Issue,
    Profile,
    Project,
    ProjectIdentifier,
    ProjectMember,
    State,
    User,
    Workspace,
    WorkspaceMember,
    WorkspaceUserProperties,
)
from plane.license.models import Instance, InstanceAdmin


if not settings.DEBUG or os.environ.get("ALLOW_LOCAL_DEMO") != "1":
    raise RuntimeError(
        "Demo seeding requires local debug settings and ALLOW_LOCAL_DEMO=1."
    )

credentials = Path("/local-dev/.env.local")
email = "developer@example.test"
existing_admin = InstanceAdmin.objects.exclude(user__email=email).exists()
if existing_admin:
    raise RuntimeError(
        "This instance already has an administrator. Demo setup will not modify it."
    )

with transaction.atomic():
    user = User.objects.filter(email=email).first()
    password = None
    if user is None:
        password = secrets.token_urlsafe(24)
        user = User(
            email=email,
            username=uuid4().hex,
            first_name="Local",
            last_name="Developer",
            is_email_verified=True,
            user_timezone="Asia/Kolkata",
        )
        user.set_password(password)
        user.save()
    elif not credentials.exists():
        raise RuntimeError(
            "Demo user already exists, but its saved credentials are missing. No password was changed."
        )

    instance = Instance.objects.first()
    if instance is None:
        instance = Instance.objects.create(
            instance_name="Local development",
            instance_id=secrets.token_hex(12),
            current_version="v1.4.3",
            latest_version="v1.4.3",
            last_checked_at=timezone.now(),
            is_setup_done=True,
            is_test=True,
            is_telemetry_enabled=False,
        )
    InstanceAdmin.objects.get_or_create(instance=instance, user=user)
    instance.is_setup_done = True
    instance.is_telemetry_enabled = False
    instance.save()

    workspace, _ = Workspace.objects.get_or_create(
        slug="local-demo", defaults={"name": "Local demo", "owner": user}
    )
    WorkspaceMember.objects.get_or_create(
        workspace=workspace, member=user, defaults={"role": 20}
    )
    WorkspaceUserProperties.objects.get_or_create(workspace=workspace, user=user)
    project, _ = Project.objects.get_or_create(
        workspace=workspace,
        identifier="DEMO",
        defaults={"name": "Local demo", "cycle_view": True, "module_view": True},
    )
    ProjectMember.objects.get_or_create(
        project=project, member=user, defaults={"workspace": workspace, "role": 20}
    )
    ProjectIdentifier.objects.get_or_create(
        project=project, defaults={"workspace": workspace, "name": project.identifier}
    )
    for state in DEFAULT_STATES:
        values = {key: value for key, value in state.items() if key != "name"}
        State.all_state_objects.get_or_create(
            project=project,
            name=state["name"],
            defaults={"workspace": workspace, **values},
        )
    profile, _ = Profile.objects.get_or_create(user=user)
    profile.is_onboarded = True
    profile.is_tour_completed = True
    profile.is_navigation_tour_completed = True
    profile.last_workspace_id = workspace.id
    profile.onboarding_step = {key: True for key in profile.onboarding_step}
    profile.save()
    issue, created = Issue.objects.get_or_create(
        project=project,
        name="Verify time tracking",
        defaults={"workspace": workspace},
    )
    if created:
        issue.save(created_by_id=user.id)

    if password:
        credentials.write_text(
            f"EMAIL={email}\nPASSWORD={password}\nPROJECT_URL=http://localhost:3000/{workspace.slug}/projects/{project.id}/issues/{issue.id}\n",
            encoding="utf-8",
        )

call_command("configure_instance")
print(
    "Local demo ready. Credentials are saved in dev/.env.local; no password was printed."
)
print(f"http://localhost:3000/{workspace.slug}/projects/{project.id}/issues/{issue.id}")
