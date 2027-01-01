// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import useSWR from "swr";
import { StateGroupIcon } from "@incursion/propel/icons";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { SettingsControlItem } from "@/components/settings/control-item";
import { SettingsSection } from "@/components/settings/section";
import { useProjectState } from "@/hooks/store/use-project-state";
import { attempt, workspaceApi } from "./plan";

type TApprovals = Record<string, string[]>;

/** Project settings > States: who may move work into a state. Everyone else's move asks them instead. */
export const ApprovalSteps = observer(function ApprovalSteps(props: {
  workspaceSlug: string;
  projectId: string;
  isAdmin: boolean;
}) {
  const { workspaceSlug, projectId, isAdmin } = props;
  const { getProjectStates } = useProjectState();
  const base = `projects/${projectId}/approvals`;
  const { data, mutate } = useSWR(
    ["approvals", workspaceSlug, projectId],
    async () => (await workspaceApi<{ approvals: TApprovals }>(workspaceSlug, base)).approvals
  );
  if (!data) return null;
  const save = async (stateId: string, approvers: string[]) => {
    // Shown at once, so a second quick pick adds to the first instead of replacing it.
    await mutate({ ...data, [stateId]: approvers }, { revalidate: false });
    if (!(await attempt(() => workspaceApi(workspaceSlug, `${base}/${stateId}`, "PUT", { approvers })))) await mutate();
  };
  return (
    <SettingsSection
      title="Approval steps"
      description="Choose who may move work into a state. When someone else tries, the work item stays where it is and the approvers get a notification. Project admins can always move it."
    >
      {(getProjectStates(projectId) ?? []).map((state) => (
        <SettingsControlItem
          key={state.id}
          title={
            <span className="flex items-center gap-2">
              <StateGroupIcon stateGroup={state.group} color={state.color} className="size-3.5" />
              {state.name}
            </span>
          }
          control={
            <MemberDropdown
              multiple
              projectId={projectId}
              value={data[state.id] ?? []}
              onChange={(approvers) => void save(state.id, approvers)}
              disabled={!isAdmin}
              buttonVariant="border-with-text"
              placeholder="No approval needed"
              showUserDetails
            />
          }
        />
      ))}
    </SettingsSection>
  );
});
