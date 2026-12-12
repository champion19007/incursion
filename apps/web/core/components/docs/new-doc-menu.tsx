/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { mutate } from "swr";
import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { CustomMenu } from "@plane/ui";
import { cn } from "@plane/utils";
import { useProject } from "@/hooks/store/use-project";
import { docHref, pageService } from "./use-workspace-docs";

/** "New page": a doc lives in a project (its collection), so the menu asks which one. */
export const NewDocMenu = observer(function NewDocMenu({
  workspaceSlug,
  className,
}: {
  workspaceSlug: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const { joinedProjectIds, getProjectById } = useProject();
  const projects = joinedProjectIds.map((id) => getProjectById(id)).filter((project) => project?.page_view);

  const create = async (projectId: string) => {
    const page = await pageService.create(workspaceSlug, projectId, { name: "", access: 0 });
    // The Docs panel, Home and Library list docs from this cache; show the new one there too.
    void mutate(["workspace-docs", workspaceSlug]);
    void navigate(docHref(workspaceSlug, { id: page.id, project_ids: [projectId] }));
  };

  return (
    <CustomMenu
      placement="bottom-start"
      maxHeight="lg"
      closeOnSelect
      customButtonClassName="w-full"
      customButton={
        <span
          className={cn(
            "flex h-8 w-full items-center gap-1.5 rounded-md border border-subtle px-2.5 text-13 font-medium whitespace-nowrap text-secondary hover:bg-layer-transparent-hover",
            className
          )}
        >
          <Plus className="size-4" />
          New page
        </span>
      }
    >
      {projects.length === 0 && (
        <CustomMenu.MenuItem disabled>Turn on Pages in a project&apos;s Features first.</CustomMenu.MenuItem>
      )}
      {projects.map((project) => (
        <CustomMenu.MenuItem key={project!.id} onClick={() => void create(project!.id)}>
          In {project!.name}
        </CustomMenu.MenuItem>
      ))}
    </CustomMenu>
  );
});
