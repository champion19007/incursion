from django.db import transaction
from uuid import UUID
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework import serializers
from rest_framework.response import Response

from plane.app.views.planning import ProjectPlanningEndpoint
from plane.app.views.base import BaseAPIView
from plane.db.models import AgileConfiguration, Page, Project, ProjectMember, ProjectPage, WorkspaceMember
from rest_framework.exceptions import PermissionDenied


class AgilePolicyEndpoint(BaseAPIView):
    def get(self, request, slug, project_id):
        project = get_object_or_404(Project, pk=project_id, workspace__slug=slug, archived_at__isnull=True)
        membership = ProjectMember.objects.filter(project=project, member=request.user, is_active=True).first()
        workspace_member = WorkspaceMember.objects.filter(
            workspace=project.workspace, member=request.user, is_active=True
        ).first()
        if not membership or not workspace_member:
            raise PermissionDenied("Active project membership is required.")
        config = AgileConfiguration.objects.filter(project=project).first()
        role = (
            next((role for role in config.roles if str(request.user.id) in role["members"]), None) if config else None
        )
        can_edit = workspace_member.role >= 15 and (
            membership.role >= 20 or membership.role >= 15 and (role is None or "manage_wiki" in role["permissions"])
        )
        if request.query_params.get("page_id"):
            page = get_object_or_404(
                Page.objects.filter(project_pages__project=project, project_pages__deleted_at__isnull=True).filter(
                    Q(access=0) | Q(owned_by=request.user)
                ),
                pk=serializers.UUIDField().run_validation(request.query_params["page_id"]),
            )
            can_edit = (
                can_edit
                and page.archived_at is None
                and (not page.is_locked or page.owned_by == request.user or membership.role >= 20)
            )
        return Response({"can_edit_wiki": bool(can_edit)})


class AgileWikiEndpoint(ProjectPlanningEndpoint):
    def pages(self, context):
        return (
            Page.objects.filter(
                project_pages__project=context["project"],
                project_pages__deleted_at__isnull=True,
                archived_at__isnull=True,
            )
            .filter(Q(access=0) | Q(owned_by=context["request"].user))
            .distinct()
        )

    def get(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        page_number = serializers.IntegerField(min_value=1).run_validation(request.query_params.get("page", 1))
        query = self.pages(context).order_by("sort_order", "name", "id")
        wiki_slug = request.query_params.get("slug")
        if wiki_slug:
            value = serializers.SlugField(max_length=255).run_validation(wiki_slug)
            match = Q(view_props__wiki_slug=value)
            try:
                match |= Q(pk=UUID(value))
            except ValueError:
                pass
            query = query.filter(match)
        search = request.query_params.get("search", "")[:255]
        if search:
            query = query.filter(name__icontains=search)
        offset, count = (page_number - 1) * 50, query.count()
        return Response(
            {
                "count": count,
                "next_page": page_number + 1 if offset + 50 < count else None,
                "results": [
                    {
                        "id": str(page.id),
                        "name": page.name,
                        "slug": page.view_props.get("wiki_slug"),
                        "updated_at": page.updated_at,
                        **({"html": page.description_html} if wiki_slug else {}),
                    }
                    for page in query[offset : offset + 50]
                ],
            }
        )

    @transaction.atomic
    def post(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        name = serializers.CharField(max_length=255).run_validation(request.data.get("name"))
        wiki_slug = serializers.SlugField(max_length=255).run_validation(request.data.get("slug") or slugify(name))
        Project.objects.select_for_update().get(pk=project_id)
        if Page.objects.filter(
            project_pages__project_id=project_id,
            project_pages__deleted_at__isnull=True,
            view_props__wiki_slug=wiki_slug,
        ).exists():
            raise serializers.ValidationError({"slug": "This wiki address is already used."})
        page = Page.objects.create(
            workspace=context["project"].workspace,
            name=name,
            owned_by=request.user,
            view_props={"wiki_slug": wiki_slug, "full_width": False},
        )
        ProjectPage.objects.create(project=context["project"], workspace=context["project"].workspace, page=page)
        return Response({"id": str(page.id), "name": page.name, "slug": wiki_slug}, status=201)

    @transaction.atomic
    def patch(self, request, slug, project_id):
        context = self.get_context(request, slug, project_id)
        pk = serializers.UUIDField().run_validation(request.data.get("id"))
        wiki_slug = serializers.SlugField(max_length=255).run_validation(request.data.get("slug"))
        Project.objects.select_for_update().get(pk=project_id)
        page = get_object_or_404(self.pages(context), pk=pk)
        if page.is_locked and page.owned_by != request.user and context["membership"].role < 20:
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("This page is locked.")
        if (
            Page.objects.filter(
                project_pages__project_id=project_id,
                project_pages__deleted_at__isnull=True,
                view_props__wiki_slug=wiki_slug,
            )
            .exclude(pk=pk)
            .exists()
        ):
            raise serializers.ValidationError({"slug": "This wiki address is already used."})
        page.view_props = {**page.view_props, "wiki_slug": wiki_slug}
        page.save(update_fields=["view_props", "updated_at"])
        return Response({"id": str(page.id), "slug": wiki_slug})
