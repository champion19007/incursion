/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Logo } from "@incursion/propel/emoji-icon-picker";
import { ProjectIcon } from "@incursion/propel/icons";
import { Tooltip } from "@incursion/propel/tooltip";
import { useProject } from "@/hooks/store/use-project";

type Props = {
  project: {
    id: string;
    completed_issues?: number;
    total_issues?: number;
  };
  isLoading?: boolean;
};

const ActiveProjectItem = observer(function ActiveProjectItem(props: Props) {
  const { project } = props;
  const { getProjectById } = useProject();
  const { id, completed_issues, total_issues } = project;

  const projectDetails = getProjectById(id);
  const done = completed_issues && total_issues ? Math.round((completed_issues / total_issues) * 100) : 0;

  if (!projectDetails) return null;

  return (
    <div className="flex w-full items-center justify-between gap-2">
      <div className="flex flex-1 items-center gap-2 overflow-hidden">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-layer-1">
          <span className="grid h-4 w-4 flex-shrink-0 place-items-center">
            {projectDetails?.logo_props ? (
              <Logo logo={projectDetails?.logo_props} size={16} />
            ) : (
              <span className="grid h-4 w-4 flex-shrink-0 place-items-center">
                <ProjectIcon className="h-4 w-4" />
              </span>
            )}
          </span>
        </div>
        <Tooltip tooltipContent={projectDetails?.name} position="top-start">
          <p className="truncate text-13 font-medium">{projectDetails?.name}</p>
        </Tooltip>
      </div>
      <span className="flex shrink-0 items-center gap-2 text-12 text-secondary tabular-nums">
        <span aria-hidden="true" className="h-1.5 w-24 overflow-hidden rounded-full bg-layer-1">
          <span className="block h-full rounded-full bg-accent-primary" style={{ width: `${done}%` }} />
        </span>
        <span className="w-16 text-right">{done}% done</span>
      </span>
    </div>
  );
});

export default ActiveProjectItem;
