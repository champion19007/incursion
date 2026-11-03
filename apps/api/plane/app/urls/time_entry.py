# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views.time_entry import ProjectTimeEntryDetailEndpoint, ProjectTimeEntryEndpoint


urlpatterns = [
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/time-entries/",
        ProjectTimeEntryEndpoint.as_view(),
        name="project-time-entries",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/time-entries/<uuid:pk>/",
        ProjectTimeEntryDetailEndpoint.as_view(),
        name="project-time-entry-detail",
    ),
]
