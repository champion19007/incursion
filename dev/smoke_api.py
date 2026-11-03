"""Exercise real local authentication and time-entry HTTP requests."""

from pathlib import Path
import os
from urllib.parse import urlparse

import requests


credentials = dict(
    line.split("=", 1)
    for line in Path("/local-dev/.env.local").read_text(encoding="utf-8").splitlines()
    if "=" in line
)
parts = urlparse(credentials["PROJECT_URL"]).path.strip("/").split("/")
slug, project_id, issue_id = parts[0], parts[2], parts[4]
base = os.environ.get("PLANE_API_URL", "http://api:8000")
client = requests.Session()
client.headers.update({"Origin": base, "Referer": f"{base}/"})
csrf = client.get(f"{base}/auth/get-csrf-token/", timeout=60)
csrf.raise_for_status()
token = csrf.json()["csrf_token"]
login = client.post(
    f"{base}/auth/sign-in/",
    data={
        "email": credentials["EMAIL"],
        "password": credentials["PASSWORD"],
        "csrfmiddlewaretoken": token,
    },
    headers={"X-CSRFToken": token},
    allow_redirects=False,
    timeout=60,
)
assert login.status_code == 302, f"Sign-in returned {login.status_code}"
assert "error_code" not in login.headers.get("Location", ""), (
    "Sign-in returned an authentication error"
)
if client.cookies.get("csrftoken"):
    client.headers["X-CSRFToken"] = client.cookies["csrftoken"]
path = f"{base}/api/workspaces/{slug}/projects/{project_id}/time-entries/"
before = client.get(path, timeout=60)
assert before.status_code == 200, (
    f"Authenticated timesheet returned {before.status_code}"
)
baseline = before.json()["total_minutes"]
created = client.post(
    path,
    json={
        "issue_id": issue_id,
        "spent_on": before.json()["week_start"],
        "duration_minutes": 60,
        "note": "Local HTTP smoke test (removed after verification)",
    },
    timeout=60,
)
assert created.status_code == 201, (
    f"Create returned {created.status_code}: {created.text}"
)
entry_path = f"{path}{created.json()['id']}/"
try:
    changed = client.patch(entry_path, json={"duration_minutes": 90}, timeout=60)
    assert changed.status_code == 200, f"Update returned {changed.status_code}"
    weekly = client.get(path, timeout=60).json()
    assert weekly["total_minutes"] == baseline + 90, (
        "Weekly total did not reflect the saved entry"
    )
    project = client.get(path, params={"scope": "project"}, timeout=60)
    assert project.status_code == 200, (
        "Project administrator could not read project totals"
    )
finally:
    deleted = client.delete(entry_path, timeout=60)
    assert deleted.status_code == 204, f"Delete returned {deleted.status_code}"
assert client.get(path, timeout=60).json()["total_minutes"] == baseline
print(
    "PASS: real sign-in, create, update, weekly aggregation, project totals, delete, and restored total."
)
