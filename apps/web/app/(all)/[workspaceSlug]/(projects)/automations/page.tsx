// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { CustomAutomationRules } from "@/components/automation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { useProject } from "@/hooks/store/use-project";

/** Automations that run on a schedule or when work changes, for each project you are in. */
function WorkspaceAutomationsPage() {
  const { joinedProjectIds, getProjectById } = useProject();
  const [picked, setPicked] = useState<string>();
  const projectId = picked && joinedProjectIds.includes(picked) ? picked : joinedProjectIds[0];

  return (
    <>
      <WorkspacePageHead title="Automations" />
      <div className="mx-auto w-full max-w-5xl px-page-x py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-20 font-semibold text-primary">Automations</h1>
            <p className="mt-1 text-13 text-tertiary">
              Rules that do the small jobs for you, on a schedule or when work changes. Project admins set them up.
            </p>
          </div>
          {joinedProjectIds.length > 0 && (
            <label className="flex items-center gap-2 text-13 text-secondary">
              Project
              <select
                value={projectId}
                onChange={(e) => setPicked(e.target.value)}
                className="rounded-md border border-subtle bg-surface-1 px-3 py-1.5 text-13 text-primary"
              >
                {joinedProjectIds.map((id) => (
                  <option key={id} value={id}>
                    {getProjectById(id)?.name ?? id}
                  </option>
                ))}
              </select>
            </label>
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
