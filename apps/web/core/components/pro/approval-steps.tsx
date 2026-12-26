// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import useSWR from "swr";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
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
    <div className="flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">Approval steps</h4>
        <p className="max-w-prose text-caption-md-regular text-secondary">
          Choose who may move work into a state. When someone else tries, the work item stays where it is and the
          approvers get a notification. Project admins can always move it.
        </p>
      </div>
      <ul className="max-w-xl divide-y divide-subtle">
        {(getProjectStates(projectId) ?? []).map((state) => (
          <li key={state.id} className="flex items-center justify-between gap-3 py-2 text-13">
            <span className="truncate">{state.name}</span>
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
          </li>
        ))}
      </ul>
    </div>
  );
});
