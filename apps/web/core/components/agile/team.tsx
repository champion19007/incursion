// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { Link } from "react-router";
import useSWR from "swr";
import { Avatar } from "@incursion/ui";
import { cn, getFileURL } from "@incursion/utils";
import { useMember } from "@/hooks/store/use-member";
import { agileService } from "@/services/agile.service";
import type { AgileTeamMember } from "@/services/agile.service";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed } from "./primitives";

const ROLE_NAMES: Record<number, string> = { 20: "Admin", 15: "Member", 5: "Guest" };

const COLUMNS: { key: keyof AgileTeamMember; label: string; hint: string }[] = [
  { key: "open", label: "Open", hint: "Assigned to them and not done yet" },
  { key: "closed", label: "Done", hint: "Assigned to them and finished" },
  { key: "created", label: "Created", hint: "Work items they added" },
  { key: "iocaine", label: "Under pressure", hint: "Their work marked “Team under pressure”" },
  { key: "comments", label: "Comments", hint: "Comments they wrote" },
];

/** Who is in the project, and how much each has open, done and written here. */
export const AgileTeam = observer(function AgileTeam({
  workspaceSlug,
  projectId,
}: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { getUserDetails } = useMember();
  const team = useSWR(["agile-team", workspaceSlug, projectId], () => agileService.team(workspaceSlug, projectId));
  return (
    <AgilePage>
      <AgileHeading title="Team" description="Everyone in this project and the work each person has here." />
      {team.isLoading && <ListLoading />}
      {team.error && !team.data && <LoadFailed message="Could not load the team." onRetry={() => void team.mutate()} />}
      {team.data?.length === 0 && (
        <EmptyState title="No members yet">Add people in the project&apos;s settings, under Members.</EmptyState>
      )}
      {!!team.data?.length && (
        <div className="overflow-x-auto rounded-lg border border-subtle">
          <table className="w-full min-w-max border-collapse text-13">
            <thead className="bg-layer-1 text-12 text-secondary">
              <tr className="border-b border-subtle">
                <th className="px-4 py-2 text-left font-medium">Member</th>
                {COLUMNS.map((column) => (
                  <th key={column.key} title={column.hint} className="px-4 py-2 text-right font-medium">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {team.data.map((member) => (
                <tr
                  key={member.user_id}
                  className="border-b border-subtle last:border-b-0 hover:bg-layer-transparent-hover"
                >
                  <td className="px-4 py-2">
                    <Link
                      to={`/${workspaceSlug}/profile/${member.user_id}`}
                      className="flex w-fit items-center gap-2.5 text-primary hover:underline"
                    >
                      <Avatar
                        name={member.display_name}
                        src={getFileURL(getUserDetails(member.user_id)?.avatar_url ?? "")}
                        size={24}
                        showTooltip={false}
                      />
                      <span className="font-medium">{member.display_name || "Unknown"}</span>
                      <span className="text-12 text-secondary">{ROLE_NAMES[member.role]}</span>
                    </Link>
                  </td>
                  {COLUMNS.map(({ key }) => (
                    <td
                      key={key}
                      className={cn(
                        "px-4 py-2 text-right tabular-nums",
                        member[key] === 0 ? "text-tertiary" : "text-primary"
                      )}
                    >
                      {member[key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AgilePage>
  );
});
