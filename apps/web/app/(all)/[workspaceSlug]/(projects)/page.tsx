/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { useParams, useRouter } from "next/navigation";
// components
import { useTranslation } from "@plane/i18n";
import { AppHeader } from "@/components/core/app-header";
import { ContentWrapper } from "@/components/core/content-wrapper";
import { PageHead } from "@/components/core/page-title";
import { WorkspaceHomeView } from "@/components/home";
import { preferences, startPath } from "@/edge/preferences";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUser } from "@/hooks/store/user";
// local components
import { WorkspaceDashboardHeader } from "./header";

function WorkspaceDashboardPage() {
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();
  const { workspaceSlug } = useParams();
  const router = useRouter();
  const { data: me } = useUser();

  // Settings > Preferences > Default home view: once per visit, when the workspace first opens, so
  // Home stays reachable from the sidebar afterwards.
  useEffect(() => {
    const slug = workspaceSlug?.toString();
    const view = preferences().homeView;
    if (!slug || view === "home" || (view === "your-work" && !me?.id)) return;
    // Only when the app was opened here (or at "/", which leads here), not on a later click on Home.
    if (!["/", `/${slug}`, `/${slug}/`].includes(startPath)) return;
    const flag = `qwertyqas:opened:${slug}`;
    try {
      if (sessionStorage.getItem(flag)) return;
      sessionStorage.setItem(flag, "1");
    } catch {
      return;
    }
    router.replace(view === "inbox" ? `/${slug}/notifications` : `/${slug}/profile/${me?.id}`);
  }, [workspaceSlug, me?.id, router]);
  // derived values
  const pageTitle = currentWorkspace?.name ? `${currentWorkspace?.name} - ${t("home.title")}` : undefined;

  return (
    <>
      {/* Home opens straight on the greeting; the title row stays on phones for the sidebar button. */}
      <AppHeader header={<WorkspaceDashboardHeader />} className="md:hidden" />
      <ContentWrapper>
        <PageHead title={pageTitle} />
        <WorkspaceHomeView />
      </ContentWrapper>
    </>
  );
}

export default observer(WorkspaceDashboardPage);
