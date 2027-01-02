// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { Archive, Settings2 } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { TabNavigationItem, TabNavigationList } from "@incursion/propel/tab-navigation";
import { Tooltip } from "@incursion/propel/tooltip";
import { EpicsPage } from "@/components/epics/epics-page";
import { InsightsPage } from "@/components/insights/insights-page";
import { IssuePeekOverview } from "@/components/issues/peek-overview/root";
import { StatusPage } from "@/components/status/status-page";
import { agileViewLabel, agileViewParams, agileViews, getAgileView } from "@/helpers/agile-navigation";
import type { AgileView } from "@/helpers/agile-navigation";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration } from "@/services/agile.service";
import { AgileArchive } from "./archive";
import { AgileBacklog } from "./backlog";
import { AgileBoard } from "./board";
import { AgileSettings } from "./configuration";
import { AgilePage, ListLoading, LoadFailed } from "./primitives";
import { AgileTimeline } from "./reports";
import { AgileSprints } from "./sprints";
import { AgileTeam } from "./team";
import { AgileWiki } from "./wiki";

type Props = { workspaceSlug: string; projectId: string };

/** At the right of the tabs, as icons: opened now and then, not every day. */
const SIDE_VIEWS: Partial<Record<AgileView, typeof Archive>> = { archive: Archive, settings: Settings2 };

/** Agile planning: a row of tabs, and the page the address names. */
export function ProjectAgile({ workspaceSlug, projectId }: Props) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const view = getAgileView(params);
  const config = useSWR(["agile-config", workspaceSlug, projectId], () =>
    agileService.config(workspaceSlug, projectId)
  );
  const link = (next: AgileView) => ({ search: `?${agileViewParams(params, next)}` });
  return (
    <section className="flex size-full min-h-0 flex-col bg-surface-1" aria-label={t("agile.workbench.agile_planning")}>
      <nav
        aria-label={t("agile.workbench.agile_view")}
        data-swipe-tabs="agile"
        className="flex h-11 shrink-0 items-center gap-2 border-b border-subtle px-page-x"
      >
        <TabNavigationList className="min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto">
          {agileViews
            .filter(({ id }) => !(id in SIDE_VIEWS))
            .map((tab) => (
              <Link
                key={tab.id}
                to={link(tab.id)}
                aria-current={view === tab.id ? "page" : undefined}
                className="shrink-0 rounded-md"
              >
                <TabNavigationItem isActive={view === tab.id}>{agileViewLabel(tab, t)}</TabNavigationItem>
              </Link>
            ))}
        </TabNavigationList>
        {agileViews.map((tab) => {
          const Icon = SIDE_VIEWS[tab.id];
          if (!Icon) return null;
          return (
            <Tooltip key={tab.id} tooltipContent={agileViewLabel(tab, t)}>
              <Link
                to={link(tab.id)}
                aria-label={agileViewLabel(tab, t)}
                aria-current={view === tab.id ? "page" : undefined}
                className="grid size-8 shrink-0 place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover hover:text-primary aria-[current=page]:bg-layer-transparent-active aria-[current=page]:text-primary"
              >
                <Icon className="size-4" />
              </Link>
            </Tooltip>
          );
        })}
      </nav>
      <div className="min-h-0 flex-1">
        {config.data ? (
          <View view={view} workspaceSlug={workspaceSlug} projectId={projectId} config={config.data} />
        ) : (
          <AgilePage>
            {config.error ? (
              <LoadFailed message={t("agile.workbench.could_not_load_planning")} onRetry={() => void config.mutate()} />
            ) : (
              <ListLoading />
            )}
          </AgilePage>
        )}
      </div>
      <IssuePeekOverview />
    </section>
  );
}

function View({ view, config, ...project }: Props & { view: AgileView; config: AgileConfiguration }) {
  switch (view) {
    case "backlog":
      return <AgileBacklog {...project} config={config} />;
    case "board":
      return <AgileBoard {...project} config={config} />;
    case "sprints":
      return <AgileSprints {...project} config={config} />;
    case "epics":
      return <EpicsPage {...project} />;
    case "status":
      return <StatusPage {...project} />;
    case "reports":
      return <InsightsPage {...project} />;
    case "activity":
      return <AgileTimeline {...project} config={config} />;
    case "team":
      return <AgileTeam {...project} />;
    case "wiki":
      return <AgileWiki {...project} canConfigure={config.can_configure} />;
    case "archive":
      return <AgileArchive {...project} />;
    case "settings":
      return <AgileSettings key={config.version} {...project} config={config} />;
  }
}
