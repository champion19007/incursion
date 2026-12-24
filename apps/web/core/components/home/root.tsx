/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Fragment, useState } from "react";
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
import { place } from "@/components/common/arrange";
import { ArrangeDialog } from "@/components/common/arrange-box";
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
import { HOME_CARD } from "./my-work/shared";
import { DEFAULT_HOME, HOME_AREAS, HOME_PANELS, readHome, saveHome, type THomePanel } from "./panels";
import { PageHelp } from "@/components/tutorials/page-help";
import { startPractice } from "@/components/tutorials/tutorial-host";
import { UserGreetingsView } from "./user-greetings";
import { RecentActivityWidget } from "./widgets";
import { DashboardQuickLinks } from "./widgets/links";
import { HomePeekOverviewsRoot } from "../issues/peek-overview/peek-overviews";

// Grid columns by how many columns the shown panels need on the widest screens: three at 1280px and
// up, two from 768px (Activity drops below, full width), one on phones.
const GRID_CLASS: Record<number, string> = { 2: "md:grid-cols-2", 3: "md:grid-cols-2 xl:grid-cols-3" };
const GAP = "gap-4";
// Alone in its column, Activity fills the height of the columns beside it and scrolls inside itself;
// anywhere else it has a fixed height.
const ACTIVITY_CLASS = {
  fixed: { wrapper: "h-[480px]", panel: "" },
  fill: { wrapper: "h-[480px] md:h-auto md:min-h-[480px] md:flex-1", panel: "md:absolute md:inset-0" },
  // The third column sits below the other two until 1280px.
  fillWide: { wrapper: "h-[480px] xl:h-auto xl:min-h-[480px] xl:flex-1", panel: "xl:absolute xl:inset-0" },
};

/** The older widgets keep their own headers inside the same card as the other sections. */
function WidgetCard({ children }: { children: React.ReactNode }) {
  return <div className={cn("min-w-0 py-3", HOME_CARD)}>{children}</div>;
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
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a notice, not a form's output
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-subtle px-3 py-2 text-13 text-secondary"
    >
      <span>Email isn't set up: invitations and password resets can't be sent.</span>
      <a href="/api/auth/google/start?purpose=gmail" className="font-medium text-primary underline underline-offset-4">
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
  const [shown, setShown] = useState(() => readHome(workspaceSlug));
  const { showWidgetSettings, toggleWidgetSettings } = useHome();
  const { joinedProjectIds, fetchStatus } = useProject();
  const noProjects = Boolean(fetchStatus) && joinedProjectIds.length === 0;

  const arrange = (next: THomePanel[][]) => {
    setShown(next);
    saveHome(workspaceSlug, next);
  };

  const props = { workspaceSlug, userId: user.id };
  const panels: Record<Exclude<THomePanel, "activity">, React.ReactNode> = {
    getting_started: (
      <GettingStarted workspaceSlug={workspaceSlug} onHide={() => arrange(place(shown, "getting_started", -1))} />
    ),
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
  };
  const [top = [], ...rest] = shown;
  const columns = rest.filter((column) => column.length > 0);
  const show = (panel: THomePanel, column: THomePanel[] = [], index = 0) => {
    if (panel !== "activity") return <Fragment key={panel}>{panels[panel]}</Fragment>;
    const isAlone = column.length === 1 && columns.length > 1;
    const look = ACTIVITY_CLASS[!isAlone ? "fixed" : index === 2 ? "fillWide" : "fill"];
    return (
      <div key={panel} className={cn("relative min-w-0", look.wrapper)}>
        <MyActivityPanel {...props} className={cn("h-full max-h-none", look.panel)} />
      </div>
    );
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1280px] min-w-0 flex-col gap-6 pt-8 pb-10 max-md:pt-1 max-md:pb-20">
      <ArrangeDialog
        title="Customize Home"
        isOpen={showWidgetSettings}
        onClose={() => toggleWidgetSettings(false)}
        onReset={() => arrange(DEFAULT_HOME)}
        parts={HOME_PANELS}
        areas={HOME_AREAS}
        value={shown}
        onChange={arrange}
      />
      <div className="flex items-center justify-between gap-3">
        <UserGreetingsView user={user} />
        {/* Home's ? sits by the greeting: it has no page header row. */}
        <div className="ml-auto">
          <PageHelp />
        </div>
        <Button
          variant="ghost"
          size="base"
          className="flex-shrink-0 text-tertiary"
          prependIcon={<SlidersHorizontal />}
          onClick={() => toggleWidgetSettings(true)}
        >
          <span className="max-md:sr-only">Customize</span>
        </Button>
      </div>
      <EmailSetupBanner />
      {noProjects ? (
        <FirstProject />
      ) : shown.every((area) => area.length === 0) ? (
        <p className="py-16 text-center text-13 text-tertiary">No panels shown. Use Customize to choose some.</p>
      ) : (
        <>
          {top.map((panel) => show(panel))}
          {columns.length > 0 && (
            <div className={cn("grid flex-1 grid-cols-1", GAP, GRID_CLASS[columns.length])}>
              {columns.map((column, index) => (
                <div
                  key={column.join()}
                  className={cn("flex min-w-0 flex-col gap-4", index === 2 && "md:col-span-2 xl:col-span-1")}
                >
                  {column.map((panel) => show(panel, column, index))}
                </div>
              ))}
            </div>
          )}
        </>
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
