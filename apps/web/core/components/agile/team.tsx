/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { agileService } from "@/services/agile.service";
import { EmptyState } from "./primitives";

const ROLE_NAMES: Record<number, string> = { 20: "Admin", 15: "Member", 5: "Guest" };

/** Taiga's team page: who is in the project, and what each has done here. */
export function AgileTeam({ workspaceSlug, projectId }: { workspaceSlug: string; projectId: string }) {
  const team = useSWR(["agile-team", workspaceSlug, projectId], () => agileService.team(workspaceSlug, projectId));

  if (team.isLoading) return <p className="py-4 text-12 text-secondary">Loading the team…</p>;
  if (team.error) return <p className="py-4 text-12 text-danger-primary">Could not load the team.</p>;
  if (!team.data?.length) return <EmptyState title="No members yet">Add people in the project's settings.</EmptyState>;

  return (
    <div className="overflow-x-auto">
      <table className="qa-table">
        <thead className="text-11 text-secondary">
          <tr>
            <th className="py-2 pr-4 font-medium">Member</th>
            <th className="py-2 pr-4 font-medium">Open</th>
            <th className="py-2 pr-4 font-medium">Closed</th>
            <th className="py-2 pr-4 font-medium">Created</th>
            <th className="py-2 pr-4 font-medium" title="Hard or risky work they took on">
              Iocaine
            </th>
            <th className="py-2 pr-4 font-medium">Comments</th>
          </tr>
        </thead>
        <tbody>
          {team.data.map((member) => (
            <tr key={member.user_id} className="border-t border-subtle">
              <td className="py-2 pr-4">
                <span className="font-medium">{member.display_name || "Unknown"}</span>
                <span className="ml-2 text-11 text-secondary">{ROLE_NAMES[member.role] ?? ""}</span>
              </td>
              <td className="py-2 pr-4">{member.open}</td>
              <td className="py-2 pr-4">{member.closed}</td>
              <td className="py-2 pr-4">{member.created}</td>
              <td className="py-2 pr-4">{member.iocaine}</td>
              <td className="py-2 pr-4">{member.comments}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
