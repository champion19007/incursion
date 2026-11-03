from django.urls import path

from plane.app.views.agile import (
    AgileAssignEndpoint,
    AgileBacklogEndpoint,
    AgileConfigurationEndpoint,
    AgileCyclesEndpoint,
    AgileHistoryEndpoint,
    AgileEpicLookupEndpoint,
    AgileItemEndpoint,
    AgileReorderEndpoint,
    AgileVoteEndpoint,
)
from plane.app.views.agile_operations import (
    AgileMoveEndpoint,
    AgileArchiveEndpoint,
    AgileReportsEndpoint,
    AgileTimelineEndpoint,
)
from plane.app.views.agile_portability import AgilePortabilityEndpoint
from plane.app.views.agile_transfer import AgileTransferEndpoint
from plane.app.views.agile_integrations import AgileIntegrationsEndpoint, AgileProviderReceiver
from plane.app.views.agile_wiki import AgileWikiEndpoint, AgilePolicyEndpoint

base = "workspaces/<str:slug>/projects/<uuid:project_id>/agile/"
urlpatterns = [
    path(f"{base}configuration/", AgileConfigurationEndpoint.as_view()),
    path(f"{base}backlog/", AgileBacklogEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/", AgileItemEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/history/", AgileHistoryEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/vote/", AgileVoteEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/reorder/", AgileReorderEndpoint.as_view()),
    path(f"{base}assign/", AgileAssignEndpoint.as_view()),
    path(f"{base}cycles/", AgileCyclesEndpoint.as_view()),
    path(f"{base}epics/", AgileEpicLookupEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/move/", AgileMoveEndpoint.as_view()),
    path(f"{base}archive/", AgileArchiveEndpoint.as_view()),
    path(f"{base}reports/", AgileReportsEndpoint.as_view()),
    path(f"{base}timeline/", AgileTimelineEndpoint.as_view()),
    path(f"{base}portability/", AgilePortabilityEndpoint.as_view()),
    path(f"{base}items/<uuid:pk>/transfer/", AgileTransferEndpoint.as_view()),
    path(f"{base}integrations/", AgileIntegrationsEndpoint.as_view()),
    path(f"{base}wiki/", AgileWikiEndpoint.as_view()),
    path(f"{base}policy/", AgilePolicyEndpoint.as_view()),
    path("agile-hooks/<uuid:pk>/", AgileProviderReceiver.as_view()),
]
