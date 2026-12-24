// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { CustomAutomationRules } from "@/components/automation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsProjectSwitcher } from "@/components/settings/workspace/sidebar/project-switcher";
import { useProject } from "@/hooks/store/use-project";

/** Automations that run on a schedule or when work changes, for each project you are in. */
function WorkspaceAutomationsPage() {
  const { joinedProjectIds } = useProject();
  const [picked, setPicked] = useState<string>();
  const projectId = picked && joinedProjectIds.includes(picked) ? picked : joinedProjectIds[0];

  return (
    <>
      <WorkspacePageHead title="Automations" />
      <div className="mx-auto w-full max-w-5xl px-page-x pt-8 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* The bar above already says "Automations". */}
          <p className="max-w-xl text-14 text-secondary">
            Rules that do the small jobs for you, on a schedule or when work changes.
          </p>
          {projectId && (
            <div className="w-64 max-md:w-full [&>*]:mb-0">
              <SettingsProjectSwitcher projectId={projectId} onChange={setPicked} />
            </div>
          )}
        </div>
        {projectId ? (
          <CustomAutomationRules key={projectId} projectId={projectId} />
        ) : (
          <p className="mt-10 text-center text-13 text-tertiary">Join or create a project to add automations.</p>
        )}
      </div>
    </>
  );
}

export default observer(WorkspaceAutomationsPage);
