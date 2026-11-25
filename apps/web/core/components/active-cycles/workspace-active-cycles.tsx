/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { ActiveCycleRoot } from "@/components/cycles/active-cycle/root";
import { useCycle } from "@/hooks/store/use-cycle";
import { useProject } from "@/hooks/store/use-project";

/** Every running cycle in the projects the person belongs to, each with its progress and stats. */
export const WorkspaceActiveCycles = observer(function WorkspaceActiveCycles() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { cycleMap, fetchWorkspaceCycles } = useCycle();
  const { joinedProjectIds, getProjectById } = useProject();
  const { isLoading } = useSWR(slug ? `WORKSPACE_ACTIVE_CYCLES_${slug}` : null, () => fetchWorkspaceCycles(slug), {
    revalidateOnFocus: false,
  });

  const name = (projectId: string) => getProjectById(projectId)?.name ?? "";
  const active = Object.values(cycleMap)
    .filter(
      (cycle) =>
        cycle.status?.toLowerCase() === "current" && !cycle.archived_at && joinedProjectIds.includes(cycle.project_id)
    )
    // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is not available in this target
    .sort((a, b) => name(a.project_id).localeCompare(name(b.project_id)));

  if (active.length === 0) {
    return (
      <p className="p-8 text-center text-13 text-secondary">
        {isLoading ? "Loading active cycles…" : "No cycle is running in your projects right now."}
      </p>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {active.map((cycle) => (
        <section key={cycle.id} className="flex flex-col">
          <Link
            href={`/${slug}/projects/${cycle.project_id}/cycles/`}
            className="border-b border-subtle bg-layer-1 px-6 py-2.5 text-13 font-medium text-secondary hover:text-primary"
          >
            {name(cycle.project_id)}
          </Link>
          <ActiveCycleRoot workspaceSlug={slug} projectId={cycle.project_id} cycleId={cycle.id} showHeader={false} />
        </section>
      ))}
    </div>
  );
});
