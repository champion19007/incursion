/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import type { IProject } from "@incursion/types";
import { TabLinks } from "@/components/common/tab-links";
import { useProject } from "@/hooks/store/use-project";

const ARCHIVES_TAB_LIST: {
  key: string;
  label: string;
  shouldRender: (projectDetails: IProject) => boolean;
}[] = [
  {
    key: "issues",
    label: "Work items",
    shouldRender: () => true,
  },
  {
    key: "cycles",
    label: "Cycles",
    shouldRender: (projectDetails) => projectDetails.cycle_view,
  },
  {
    key: "modules",
    label: "Modules",
    shouldRender: (projectDetails) => projectDetails.module_view,
  },
];

export const ArchiveTabsList = observer(function ArchiveTabsList() {
  const { workspaceSlug, projectId } = useParams();
  const pathname = usePathname();
  const { getProjectById } = useProject();

  if (!projectId) return null;
  const projectDetails = getProjectById(projectId?.toString());
  if (!projectDetails) return null;

  return (
    <TabLinks
      label="Archives"
      tabs={ARCHIVES_TAB_LIST.filter((tab) => tab.shouldRender(projectDetails)).map((tab) => ({
        href: `/${workspaceSlug}/projects/${projectId}/archives/${tab.key}`,
        label: tab.label,
        isActive: pathname.includes(`/archives/${tab.key}`),
      }))}
    />
  );
});
