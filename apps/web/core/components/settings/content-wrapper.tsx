/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import { ProjectIcon } from "@plane/propel/icons";
import { ScrollArea } from "@plane/propel/scrollarea";
import { cn } from "@plane/utils";
// components
import { SwitcherIcon } from "@/components/common/switcher-label";
// hooks
import { useProject } from "@/hooks/store/use-project";

/** Which project a project page changes, above its title. */
const SettingsProjectName = observer(function SettingsProjectName() {
  const { projectId } = useParams();
  const { getPartialProjectById } = useProject();
  const project = projectId ? getPartialProjectById(projectId.toString()) : undefined;
  if (!project) return null;

  return (
    <div className="mb-3 flex items-center gap-1.5 text-13 font-medium text-secondary">
      <SwitcherIcon logo_props={project.logo_props} LabelIcon={ProjectIcon} size={14} type="material" />
      <span className="truncate">{project.name}</span>
    </div>
  );
});

type Props = {
  children: React.ReactNode;
  /** Wider, for tables and lists with many columns. */
  hugging?: boolean;
};

/** Every settings page: one centred column, as in Linear. */
export function SettingsContentWrapper(props: Props) {
  const { children, hugging = false } = props;

  return (
    <div className="@container flex size-full min-w-0 grow flex-col overflow-hidden">
      <ScrollArea scrollType="hover" orientation="vertical" size="sm" className="size-full grow overflow-y-scroll">
        <div
          className={cn(
            "qq-settings mx-auto w-full px-page-x pt-5 pb-16 md:px-8 md:pt-12",
            hugging ? "max-w-5xl" : "max-w-3xl"
          )}
        >
          <SettingsProjectName />
          {children}
        </div>
      </ScrollArea>
    </div>
  );
}
