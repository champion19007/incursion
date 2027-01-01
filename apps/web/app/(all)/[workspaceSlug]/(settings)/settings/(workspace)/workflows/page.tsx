// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronDown, Workflow } from "lucide-react";
import { getButtonStyling } from "@incursion/propel/button";
import { StateGroupIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { CustomMenu } from "@incursion/ui";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { WORKFLOW_TEMPLATES, templatesToAdd, workflowNames, workflowOf } from "@/lib/workflow-templates";

function WorkflowsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { joinedProjectIds, getProjectById } = useProject();
  const { fetchWorkspaceStates, getProjectStates, createState } = useProjectState();
  useSWR(slug ? ["workspace-states", slug] : null, () => fetchWorkspaceStates(slug));
  const [adding, setAdding] = useState<string | null>(null);

  const addWorkflow = async (projectId: string, workflow: string) => {
    setAdding(projectId);
    try {
      for (const state of WORKFLOW_TEMPLATES[workflow] ?? []) {
        // oxlint-disable-next-line no-await-in-loop -- states take their board order from when they were made
        await createState(slug, projectId, { ...state, workflow });
      }
      setToast({ type: TOAST_TYPE.SUCCESS, title: `${workflow} workflow added` });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not added", message: "Only project admins can change workflows." });
    } finally {
      setAdding(null);
    }
  };

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Workflows" />
      <div className="flex w-full flex-col gap-y-4">
        <SettingsHeading
          title="Workflows"
          description="A workflow is the states one kind of work moves through. A project can keep several, such as Engineering, Feature Requests and Marketing, so they don't pile up together: its board shows one workflow at a time."
        />
        <ul className="flex flex-col gap-3">
          {joinedProjectIds.map((projectId) => {
            const project = getProjectById(projectId);
            const states = getProjectStates(projectId) ?? [];
            const templates = templatesToAdd(states);
            return (
              <li key={projectId} className="flex flex-col gap-2 rounded-xl border border-subtle bg-layer-2 px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex-1 truncate text-14 font-medium text-primary">{project?.name}</span>
                  {templates.length > 0 && (
                    <CustomMenu
                      placement="bottom-end"
                      closeOnSelect
                      disabled={adding === projectId}
                      customButton={
                        <span className={getButtonStyling("secondary", "sm")}>
                          {adding === projectId ? "Adding..." : "Add workflow"}
                          <ChevronDown className="size-3" />
                        </span>
                      }
                    >
                      {templates.map((name) => (
                        <CustomMenu.MenuItem key={name} onClick={() => void addWorkflow(projectId, name)}>
                          {name}
                        </CustomMenu.MenuItem>
                      ))}
                    </CustomMenu>
                  )}
                  <Link
                    href={`/${slug}/settings/projects/${projectId}/states`}
                    className="rounded-md border border-subtle px-2.5 py-1 text-13 text-secondary hover:bg-layer-transparent-hover"
                  >
                    Edit states
                  </Link>
                </div>
                {workflowNames(states).map((workflow) => (
                  <div key={workflow} className="flex items-start gap-3 border-t border-subtle pt-2">
                    <span className="flex w-40 shrink-0 items-center gap-1.5 text-13 text-secondary">
                      <Workflow className="size-3.5 text-tertiary" />
                      {workflow}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {states
                        .filter((state) => workflowOf(state) === workflow)
                        .map((state) => (
                          <span
                            key={state.id}
                            className="flex items-center gap-1 rounded-sm bg-layer-2 px-1.5 py-0.5 text-12 text-secondary"
                          >
                            <StateGroupIcon stateGroup={state.group} color={state.color} className="size-3" />
                            {state.name}
                          </span>
                        ))}
                    </div>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
        <p className="text-12 text-tertiary">
          Adding a workflow makes new states for it; no work item moves. Choose which workflow a board shows from the
          Workflow menu above the board.
        </p>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(WorkflowsPage);
