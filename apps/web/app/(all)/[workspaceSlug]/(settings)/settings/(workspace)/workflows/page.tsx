// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Workflow } from "lucide-react";
import { Button } from "@plane/propel/button";
import { StateGroupIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { missingStates } from "@/lib/workflow-templates";

function WorkflowsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { joinedProjectIds, getProjectById } = useProject();
  const { fetchWorkspaceStates, getProjectStates, createState } = useProjectState();
  useSWR(slug ? ["workspace-states", slug] : null, () => fetchWorkspaceStates(slug));
  const [adding, setAdding] = useState<string | null>(null);

  const addEngineering = async (projectId: string) => {
    setAdding(projectId);
    try {
      // One at a time, so they land in board order.
      for (const state of missingStates(getProjectStates(projectId) ?? [])) {
        // oxlint-disable-next-line no-await-in-loop -- states take their order from when they were made
        await createState(slug, projectId, state);
      }
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Engineering states added" });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not added", message: "Only project admins can change states." });
    } finally {
      setAdding(null);
    }
  };

  return (
    <SettingsContentWrapper hugging>
      <WorkspacePageHead title="Workflows" />
      <div className="flex w-full flex-col gap-y-4">
        <SettingsHeading
          title="Workflows"
          description="A workflow is the states a work item moves through, from creation to completion. Each project has its own; its board shows one column per state."
        />
        <ul className="flex flex-col gap-2">
          {joinedProjectIds.map((projectId) => {
            const project = getProjectById(projectId);
            const states = getProjectStates(projectId) ?? [];
            const missing = missingStates(states).length;
            return (
              <li key={projectId} className="flex items-start gap-3 rounded-md border border-subtle px-4 py-3">
                <Workflow className="mt-0.5 size-4 shrink-0 text-tertiary" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex items-baseline gap-3">
                    <span className="text-14 font-medium text-primary">{project?.name}</span>
                    <span className="text-12 text-tertiary">{states.length} states</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {states.map((state) => (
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
                <div className="flex shrink-0 gap-2">
                  {missing > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={adding === projectId}
                      onClick={() => void addEngineering(projectId)}
                    >
                      Add engineering states
                    </Button>
                  )}
                  <Link
                    href={`/${slug}/settings/projects/${projectId}/states`}
                    className="rounded-md border border-subtle px-2.5 py-1 text-13 text-secondary hover:bg-layer-transparent-hover"
                  >
                    Edit
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-12 text-tertiary">
          Engineering states: Backlog, Unscheduled, Ready for Development, In Development, Ready for Review, Ready for
          Deploy and Completed. Existing states stay, so no work item changes state.
        </p>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(WorkflowsPage);
