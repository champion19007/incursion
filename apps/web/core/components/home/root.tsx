/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Fragment, lazy, Suspense, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import useSWR from "swr";
// plane imports
import { Button } from "@plane/propel/button";
import type { IUser } from "@plane/types";
import { ContentWrapper } from "@plane/ui";
import { cn } from "@plane/utils";
// hooks
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useHome } from "@/hooks/store/use-home";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
// plane web imports
// local imports
import { GettingStarted } from "./getting-started";
import { MyActivityPanel } from "./my-work/activity";
import { MyChecklistPanel } from "./my-work/checklist";
import { MyOpenWorkPanel, UpcomingDuePanel } from "./my-work/root";
import { homeLayout, readPanels, savePanels, togglePanel, type THomePanel } from "./panels";
import { PageHelp } from "@/components/tutorials/page-help";
import { startPractice } from "@/components/tutorials/tutorial-host";
import { UserGreetingsView } from "./user-greetings";
import { RecentActivityWidget } from "./widgets";
import { DashboardQuickLinks } from "./widgets/links";
import { ManageWidgetsModal } from "./widgets/manage";
import { HomePeekOverviewsRoot } from "../issues/peek-overview/peek-overviews";

// Stickies use the editor and are an optional panel: load them only when the panel is shown.
const StickiesWidget = lazy(() => import("@/components/stickies/widget").then((m) => ({ default: m.StickiesWidget })));

// Grid columns by how many columns the shown panels need on the widest screens: three at 1280px and
// up, two from 768px (Activity drops below, full width), one on phones.
const GRID_CLASS: Record<number, string> = { 2: "md:grid-cols-2", 3: "md:grid-cols-2 xl:grid-cols-3" };
// Activity fills the height of the columns beside it and scrolls inside itself; alone or below the
// other panels it gets a fixed height.
const ACTIVITY_CLASS: Record<number, { wrapper: string; panel: string }> = {
  1: { wrapper: "h-[560px]", panel: "" },
  2: { wrapper: "h-[480px] md:h-auto md:min-h-[480px]", panel: "md:absolute md:inset-0" },
  3: {
    wrapper: "h-[480px] md:col-span-2 xl:col-span-1 xl:h-auto xl:min-h-[480px]",
    panel: "xl:absolute xl:inset-0",
  },
};

/** The older widgets keep their own headers, so they only need the card around them. */
function WidgetCard({ children }: { children: React.ReactNode }) {
  return <div className="min-w-0 rounded-lg border border-subtle bg-surface-1 p-4">{children}</div>;
}

/** Instance admins only (the endpoint answers 403 to everyone else): invitations, emailed sign-in
 * codes and password resets fail until the server can send email. */
function EmailSetupBanner() {
  const { data } = useSWR("ADMIN_SAFETY_NETS", async () => {
    const response = await fetch("/api/admin/safety-nets", { credentials: "same-origin" });
    return response.ok ? ((await response.json()) as { configured: { email: boolean } }) : null;
  });
  if (!data || data.configured.email) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning-subtle bg-warning-subtle px-4 py-2.5 text-13 text-primary"
    >
      <span>Email isn't set up: invitations and password resets can't be sent.</span>
      <a href="/api/auth/google/start?purpose=gmail" className="font-semibold text-accent-primary hover:underline">
        Connect Gmail
      </a>
    </div>
  );
}

/** A workspace with no projects yet: every panel would be empty, so Home offers the first step. */
function FirstProject() {
  const { toggleCreateProjectModal } = useCommandPalette();
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 rounded-lg border border-subtle bg-surface-1 px-6 py-16 text-center">
      <h2 className="text-20 font-semibold text-primary">Create your first project</h2>
      <p className="max-w-md text-14 text-secondary">
        A project holds your work items, cycles and pages. Start one, or look around a practice project filled with
        sample work first.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button variant="primary" size="lg" onClick={() => toggleCreateProjectModal(true)}>
          Create a project
        </Button>
        <Button variant="secondary" size="lg" onClick={() => startPractice()}>
          Try a practice project
        </Button>
      </div>
    </section>
  );
}

/** Home, with the panels the person chose. */
const HomePanels = observer(function HomePanels({ workspaceSlug, user }: { workspaceSlug: string; user: IUser }) {
  const [shown, setShown] = useState(() => readPanels(workspaceSlug));
  // The header's Manage widgets button opens the same Customize dialog.
  const { showWidgetSettings, toggleWidgetSettings } = useHome();
  const { joinedProjectIds, fetchStatus } = useProject();
  const noProjects = Boolean(fetchStatus) && joinedProjectIds.length === 0;

  const toggle = (panel: THomePanel) => {
    const next = togglePanel(shown, panel);
    setShown(next);
    savePanels(workspaceSlug, next);
  };

  const props = { workspaceSlug, userId: user.id };
  const panels: Partial<Record<THomePanel, React.ReactNode>> = {
    open_work: <MyOpenWorkPanel {...props} />,
    checklist: <MyChecklistPanel {...props} />,
    upcoming_due: <UpcomingDuePanel {...props} />,
    quick_links: (
      <WidgetCard>
        <DashboardQuickLinks workspaceSlug={workspaceSlug} />
      </WidgetCard>
    ),
    recents: (
      <WidgetCard>
        <RecentActivityWidget workspaceSlug={workspaceSlug} />
      </WidgetCard>
    ),
    stickies: (
      <WidgetCard>
        <Suspense fallback={null}>
          <StickiesWidget />
        </Suspense>
      </WidgetCard>
    ),
  };
  const layout = homeLayout(shown);
  const activity = ACTIVITY_CLASS[layout.columnCount];

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1600px] min-w-0 flex-col gap-4 py-4">
      <ManageWidgetsModal
        isModalOpen={showWidgetSettings}
        handleOnClose={() => toggleWidgetSettings(false)}
        shown={shown}
        onToggle={toggle}
      />
      <div className="flex items-center justify-between gap-3">
        <UserGreetingsView user={user} />
        {/* Home's ? sits by the greeting: on desktop it has no page header row. */}
        <div className="ml-auto hidden md:block">
          <PageHelp />
        </div>
        <Button
          variant="ghost"
          size="base"
          className="flex-shrink-0 text-tertiary"
          prependIcon={<SlidersHorizontal />}
          onClick={() => toggleWidgetSettings(true)}
        >
          Customize
        </Button>
      </div>
      <EmailSetupBanner />
      {noProjects ? <FirstProject /> : layout.gettingStarted && <GettingStarted workspaceSlug={workspaceSlug} />}
      {noProjects ? null : layout.columnCount === 0 ? (
        <p className="py-16 text-center text-13 text-tertiary">No panels shown. Use Customize to choose some.</p>
      ) : (
        <div className={cn("grid flex-1 grid-cols-1 gap-4", GRID_CLASS[layout.columnCount])}>
          {layout.columns.map((column) => (
            <div key={column.join()} className="flex min-w-0 flex-col gap-4">
              {column.map((panel) => (
                <Fragment key={panel}>{panels[panel]}</Fragment>
              ))}
            </div>
          ))}
          {layout.activity && activity && (
            <div className={cn("relative min-w-0", activity.wrapper)}>
              <MyActivityPanel {...props} className={cn("h-full max-h-none", activity.panel)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export const WorkspaceHomeView = observer(function WorkspaceHomeView() {
  // store hooks
  const { workspaceSlug } = useParams();
  const { data: currentUser } = useUser();

  // The welcome tour is the guided one in components/tutorials (TutorialHost), not Plane's slideshow.
  return (
    <>
      <HomePeekOverviewsRoot />
      <ContentWrapper className="mx-auto scrollbar-hide bg-surface-1 px-page-x">
        {workspaceSlug && currentUser && (
          <HomePanels key={workspaceSlug.toString()} workspaceSlug={workspaceSlug.toString()} user={currentUser} />
        )}
      </ContentWrapper>
    </>
  );
});
