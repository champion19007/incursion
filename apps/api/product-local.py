"""Initialize and serve the local instance without repeated Django imports."""

import hashlib
import os
import platform

import django
from django.core.management import call_command

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "plane.settings.local")

django.setup()

call_command("wait_for_db")
call_command("wait_for_migrations")
signature = hashlib.sha256(platform.node().encode()).hexdigest()
call_command("register_instance", signature)
call_command("configure_instance")
call_command("create_bucket")
call_command("clear_cache")
call_command("runserver", "0.0.0.0:8000", use_reloader=False)
