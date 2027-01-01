/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { EmptyStateDetailed } from "@incursion/propel/empty-state";
import { Logo } from "@incursion/propel/emoji-icon-picker";
import { PageIntro } from "@/components/common/page-intro";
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

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <PageIntro
        title="Active cycles"
        description="Every cycle running now in your projects, and how far along it is."
      />
      {active.length === 0 && isLoading && <p className="px-5 text-13 text-tertiary">Loading active cycles…</p>}
      {active.length === 0 && !isLoading && (
        <EmptyStateDetailed
          assetKey="cycle"
          title="No cycle is running"
          description="Start a cycle in one of your projects and its progress shows here."
        />
      )}
      {active.map((cycle) => {
        const project = getProjectById(cycle.project_id);
        return (
          <section key={cycle.id} aria-label={cycle.name} className="flex flex-col pb-4">
            <Link
              href={`/${slug}/projects/${cycle.project_id}/cycles/`}
              className="flex items-center gap-2 self-start px-5 py-2 text-13 font-medium text-secondary hover:text-primary"
            >
              {project?.logo_props && <Logo logo={project.logo_props} size={14} />}
              {project?.name}
            </Link>
            <ActiveCycleRoot workspaceSlug={slug} projectId={cycle.project_id} cycleId={cycle.id} showHeader={false} />
          </section>
        );
      })}
    </div>
  );
});
