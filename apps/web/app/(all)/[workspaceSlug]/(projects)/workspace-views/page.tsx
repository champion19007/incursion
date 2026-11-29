/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useState } from "react";
import { observer } from "mobx-react";
// plane imports
import { DEFAULT_GLOBAL_VIEWS_LIST } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
// components
import { ToolbarSearch } from "@/components/common/labelled-control";
import { PageHead } from "@/components/core/page-title";
import { GlobalDefaultViewListItem } from "@/components/workspace/views/default-view-list-item";
import { CreateUpdateWorkspaceViewModal } from "@/components/workspace/views/modal";
import { GlobalViewsList } from "@/components/workspace/views/views-list";
// hooks
import { useGlobalView } from "@/hooks/store/use-global-view";
import { useWorkspace } from "@/hooks/store/use-workspace";

function Section({ title, about, children }: { title: string; about: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-14 font-bold text-primary">{title}</h2>
        <p className="text-12 text-secondary">{about}</p>
      </div>
      {children}
    </section>
  );
}

function WorkspaceViewsPage() {
  const [query, setQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  // store
  const { currentWorkspace } = useWorkspace();
  const { currentWorkspaceViews } = useGlobalView();
  const { t } = useTranslation();
  // derived values
  const pageTitle = currentWorkspace?.name ? `${currentWorkspace?.name} - All Views` : undefined;
  const builtIn = DEFAULT_GLOBAL_VIEWS_LIST.filter((v) => t(v.i18n_label).toLowerCase().includes(query.toLowerCase()));
  const savedCount = currentWorkspaceViews?.length ?? 0;

  return (
    <>
      <PageHead title={pageTitle} />
      <CreateUpdateWorkspaceViewModal isOpen={isCreating} onClose={() => setIsCreating(false)} />
      <div className="vertical-scrollbar scrollbar-lg h-full w-full overflow-y-auto">
        <div className="flex w-full flex-col gap-7 px-4 pt-2 pb-8 md:px-[26px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToolbarSearch value={query} onChange={setQuery} placeholder="Search views..." />
            <span className="text-12 text-tertiary">
              {DEFAULT_GLOBAL_VIEWS_LIST.length} built in · {savedCount} saved
            </span>
          </div>

          {builtIn.length > 0 && (
            <Section title="Built in" about="Ready-made lists of work items across all your projects.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {builtIn.map((option) => (
                  <GlobalDefaultViewListItem key={option.key} view={option} />
                ))}
              </div>
            </Section>
          )}

          <Section title="Saved views" about="Filters people saved, shared with everyone in the workspace.">
            <GlobalViewsList searchQuery={query} onCreate={() => setIsCreating(true)} />
          </Section>
        </div>
      </div>
    </>
  );
}

export default observer(WorkspaceViewsPage);
