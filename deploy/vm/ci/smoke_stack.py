"""End-to-end smoke test for a running Qwertyqas backend (deploy/vm stack).

Goes through the public backend URL the way the Vercel front end does:
instance admin set-up, sign-in, workspace/project/work item creation, a time entry,
and a file attachment uploaded with the API's presigned POST and downloaded again.

    python3 smoke_stack.py https://api.example.com --origin https://app.example.com

Environment: SMOKE_EMAIL / SMOKE_PASSWORD (defaults are for throwaway CI stacks only),
SMOKE_INSECURE=1 to accept a self-signed certificate (Caddy's internal CA in CI).
Run it only against a fresh instance: it creates the first instance administrator.
"""

import argparse
import os
import sys
import uuid

import requests
import urllib3


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("base", help="backend origin, e.g. https://api.example.com")
    parser.add_argument(
        "--origin",
        required=True,
        help="front-end origin listed in CORS_ALLOWED_ORIGINS",
    )
    parser.add_argument("--skip-upload", action="store_true")
    args = parser.parse_args()

    base = args.base.rstrip("/")
    email = os.environ.get("SMOKE_EMAIL", "smoke-admin@example.com")
    password = os.environ.get("SMOKE_PASSWORD", f"Smoke-{uuid.uuid4().hex}")
    verify = os.environ.get("SMOKE_INSECURE") != "1"
    if not verify:
        urllib3.disable_warnings()

    client = requests.Session()
    client.verify = verify
    client.headers.update({"Origin": args.origin, "Referer": f"{args.origin}/"})

    def csrf() -> str:
        response = client.get(f"{base}/auth/get-csrf-token/", timeout=60)
        response.raise_for_status()
        return response.json()["csrf_token"]

    def form_post(path: str, data: dict) -> requests.Response:
        token = csrf()
        return client.post(
            f"{base}{path}",
            data={**data, "csrfmiddlewaretoken": token},
            headers={"X-CSRFToken": token},
            allow_redirects=False,
            timeout=60,
        )

    def ok(response: requests.Response, *codes: int) -> requests.Response:
        if response.status_code not in codes:
            raise AssertionError(
                f"{response.request.method} {response.url} -> {response.status_code}: {response.text[:500]}"
            )
        return response

    instance = ok(client.get(f"{base}/api/instances/", timeout=60), 200).json()
    print(
        "instance reachable; setup done:",
        instance.get("instance", {}).get("is_setup_done"),
    )

    signup = form_post(
        "/api/instances/admins/sign-up/",
        {
            "email": email,
            "password": password,
            "first_name": "Smoke",
            "last_name": "Test",
            "company_name": "Smoke",
            "is_telemetry_enabled": "False",
        },
    )
    assert signup.status_code == 302 and "error_code" not in signup.headers.get(
        "Location", ""
    ), f"admin sign-up failed: {signup.status_code} {signup.headers.get('Location')}"

    client.cookies.clear()
    login = form_post("/auth/sign-in/", {"email": email, "password": password})
    assert login.status_code == 302 and "error_code" not in login.headers.get(
        "Location", ""
    ), f"sign-in failed: {login.status_code} {login.headers.get('Location')}"
    assert client.cookies.get("session-id"), "no session cookie after sign-in"
    client.headers["X-CSRFToken"] = client.cookies.get("csrftoken") or csrf()
    me = ok(client.get(f"{base}/api/users/me/", timeout=60), 200).json()
    print("signed in as", me["email"])

    slug = f"smoke-{uuid.uuid4().hex[:8]}"
    ok(
        client.post(
            f"{base}/api/workspaces/",
            json={"name": "Smoke", "slug": slug, "organization_size": "1-10"},
            timeout=60,
        ),
        201,
    )
    project = ok(
        client.post(
            f"{base}/api/workspaces/{slug}/projects/",
            json={"name": "Smoke", "identifier": "SMK", "network": 2},
            timeout=60,
        ),
        201,
    ).json()
    issue = ok(
        client.post(
            f"{base}/api/workspaces/{slug}/projects/{project['id']}/issues/",
            json={"name": "Smoke work item"},
            timeout=60,
        ),
        201,
    ).json()
    print("created work item", f"{project['identifier']}-{issue['sequence_id']}")

    entries = f"{base}/api/workspaces/{slug}/projects/{project['id']}/time-entries/"
    week = ok(client.get(entries, timeout=60), 200).json()
    ok(
        client.post(
            entries,
            json={
                "issue_id": issue["id"],
                "spent_on": week["week_start"],
                "duration_minutes": 45,
                "note": "smoke",
            },
            timeout=60,
        ),
        201,
    )
    total = ok(client.get(entries, timeout=60), 200).json()["total_minutes"]
    assert total == week["total_minutes"] + 45, (
        f"time total {total} did not include the new entry"
    )
    print("logged 45 minutes; weekly total", total)

    if not args.skip_upload:
        content = f"qwertyqas smoke upload {uuid.uuid4().hex}\n".encode()
        attachments = f"{base}/api/assets/v2/workspaces/{slug}/projects/{project['id']}/issues/{issue['id']}/attachments/"
        presign = ok(
            client.post(
                attachments,
                json={"name": "smoke.txt", "type": "text/plain", "size": len(content)},
                timeout=60,
            ),
            200,
        ).json()
        upload = presign["upload_data"]
        stored = requests.post(
            upload["url"],
            data=upload["fields"],
            files={"file": ("smoke.txt", content, "text/plain")},
            timeout=60,
            verify=verify,
        )
        assert stored.status_code in (200, 201, 204), (
            f"storage rejected the presigned POST: {stored.status_code} {stored.text[:300]}"
        )
        ok(
            client.patch(f"{attachments}{presign['asset_id']}/", json={}, timeout=60),
            200,
            204,
        )
        download = ok(
            client.get(
                f"{attachments}{presign['asset_id']}/",
                allow_redirects=False,
                timeout=60,
            ),
            302,
        )
        fetched = requests.get(download.headers["Location"], timeout=60, verify=verify)
        assert fetched.content == content, (
            "downloaded attachment differs from the upload"
        )
        print("uploaded and downloaded an attachment through presigned URLs")

    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
