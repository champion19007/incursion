/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { ImportPanel } from "@/components/workspace/settings/import-panel";
import { useWorkspace } from "@/hooks/store/use-workspace";

/** Workspace settings > Imports: bring work from another tool or project into a project. */
function ImportsPage() {
  const { currentWorkspace } = useWorkspace();
  return (
    <SettingsContentWrapper>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - Imports` : undefined} />
      <SettingsHeading title="Imports" description="Bring work in from another tool, or copy it between projects." />
      <ImportPanel />
    </SettingsContentWrapper>
  );
}

export default observer(ImportsPage);
