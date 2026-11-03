from rest_framework.exceptions import PermissionDenied

from plane.db.models import AgileConfiguration, ProjectMember


CAPABILITIES = {
    "view_work",
    "create_work",
    "edit_work",
    "delete_work",
    "comment",
    "vote",
    "plan_sprints",
    "manage_wiki",
    "view_reports",
    "export",
    "configure",
}


def project_capabilities(project_id, user):
    membership = ProjectMember.objects.filter(project_id=project_id, member=user, is_active=True).first()
    if not membership:
        return set()
    if membership.role >= 20:
        return set(CAPABILITIES)
    config = AgileConfiguration.objects.filter(project_id=project_id).only("roles").first()
    role = next((role for role in config.roles if str(user.id) in role.get("members", [])), None) if config else None
    return set(role["permissions"]) if role else set(CAPABILITIES)


def capability(request):
    match = getattr(request, "resolver_match", None)
    path = (getattr(match, "route", None) or request.path).lower()
    read = request.method in ("GET", "HEAD", "OPTIONS")
    if "configuration" in path or "/settings/" in path or "/states/" in path or "/members/" in path:
        return "view_work" if read else "configure"
    if "/reports/" in path or "/analytics/" in path:
        return "view_reports"
    if "/export" in path or request.query_params.get("export"):
        return "export"
    if "/vote/" in path or "/votes/" in path:
        return "view_work" if read else "vote"
    if "comment" in path or "reaction" in path:
        return "view_work" if read else "comment"
    if "/pages/" in path or "/wiki/" in path:
        return "view_work" if read else "manage_wiki"
    if "/cycles/" in path or "/assign/" in path or "/reorder/" in path:
        return "view_work" if read else "plan_sprints"
    if read:
        return "view_work"
    if request.method == "POST" and path.endswith("/convert/") and ("/ideas/" in path or "/cards/" in path):
        return "create_work"
    if request.method == "DELETE":
        return "delete_work"
    if request.method == "POST" and (
        path.endswith("/issues/") or path.endswith("/work-items/") or path.endswith("/backlog/")
    ):
        return "create_work"
    return "edit_work"


def enforce_project_policy(request, kwargs):
    if not request.user.is_authenticated:
        return
    project_id = kwargs.get("project_id")
    if not project_id and kwargs.get("project_identifier"):
        from plane.db.models import Project

        project_id = (
            Project.objects.filter(identifier=kwargs["project_identifier"], workspace__slug=kwargs.get("slug"))
            .values_list("id", flat=True)
            .first()
        )
    if not project_id:
        return
    config = AgileConfiguration.objects.filter(project_id=project_id).only("roles").first()
    if not config or not config.roles:
        return
    membership = ProjectMember.objects.filter(project_id=project_id, member=request.user, is_active=True).first()
    if not membership or membership.role >= 20:
        return
    role = next((role for role in config.roles if str(request.user.id) in role.get("members", [])), None)
    if role is None:
        return
    permissions = role.get("permissions", [])
    required = capability(request)
    if "view_work" not in permissions or required not in permissions:
        raise PermissionDenied(f"Your project role does not permit {required.replace('_', ' ')}.")
