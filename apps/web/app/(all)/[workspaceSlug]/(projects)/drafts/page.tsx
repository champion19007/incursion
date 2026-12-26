/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// components
import { PageIntro } from "@/components/common/page-intro";
import { WorkspacePageHead } from "@/components/core/page-title";
import { WorkspaceDraftIssuesRoot } from "@/components/issues/workspace-draft";
import type { Route } from "./+types/page";

function WorkspaceDraftPage({ params }: Route.ComponentProps) {
  const { workspaceSlug } = params;

  return (
    <>
      <WorkspacePageHead title="Drafts" />
      <div className="relative flex h-full w-full flex-col overflow-hidden overflow-y-auto">
        <PageIntro title="Drafts" description="Work items you started and have not added yet. Only you see them." />
        <WorkspaceDraftIssuesRoot workspaceSlug={workspaceSlug} />
      </div>
    </>
  );
}

export default WorkspaceDraftPage;
