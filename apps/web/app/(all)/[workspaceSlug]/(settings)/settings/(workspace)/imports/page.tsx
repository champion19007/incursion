/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { CustomSelect } from "@plane/ui";
import { AgilePortability } from "@/components/agile/admin-tools";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { WorkspaceSettingsTabHeader } from "@/components/settings/workspace/tab-header";
import { useProject } from "@/hooks/store/use-project";
import { useWorkspace } from "@/hooks/store/use-workspace";

/** Workspace settings > Import: bring work from Trello, Jira, Asana, Pivotal, a CSV or GitHub into a project. */
function ImportsPage() {
  const { workspaceSlug } = useParams();
  const { currentWorkspace } = useWorkspace();
  const { joinedProjectIds, getProjectById } = useProject();
  const [projectId, setProjectId] = useState("");
  const project = projectId ? getProjectById(projectId) : undefined;

  return (
    <SettingsContentWrapper header={<WorkspaceSettingsTabHeader tab="imports" />} hugging>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - Import` : undefined} />
      <div className="flex w-full flex-col gap-y-6">
        <SettingsHeading
          title="Import"
          description="Bring work in from Trello, Jira, Asana, Pivotal Tracker, a CSV file or GitHub. Choose the project it goes into; you need to be an admin there."
        />
        <CustomSelect
          value={projectId}
          label={project?.name ?? "Choose a project"}
          onChange={(value: string) => setProjectId(value)}
          buttonClassName="border border-subtle w-64"
          input
        >
          {(joinedProjectIds ?? []).map((id) => (
            <CustomSelect.Option key={id} value={id}>
              {getProjectById(id)?.name ?? id}
            </CustomSelect.Option>
          ))}
        </CustomSelect>
        {projectId && (
          <AgilePortability
            key={projectId}
            workspaceSlug={workspaceSlug?.toString() ?? ""}
            projectId={projectId}
            onChanged={() => undefined}
          />
        )}
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(ImportsPage);
