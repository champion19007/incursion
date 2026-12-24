// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { ChevronsUpDown } from "lucide-react";
// plane imports
import { ProjectIcon } from "@plane/propel/icons";
import { CustomSearchSelect } from "@plane/ui";
// components
import { SwitcherIcon } from "@/components/common/switcher-label";
// hooks
import { useProject } from "@/hooks/store/use-project";

type Props = {
  projectId: string;
  onChange: (projectId: string) => void;
};

/** Picks the project that the "Project settings" pages open for. */
export const SettingsProjectSwitcher = observer(function SettingsProjectSwitcher(props: Props) {
  const { projectId, onChange } = props;
  // store hooks
  const { joinedProjectIds, getPartialProjectById } = useProject();

  const renderProject = (id: string) => {
    const project = getPartialProjectById(id);
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-layer-2 text-secondary">
          <SwitcherIcon logo_props={project?.logo_props} LabelIcon={ProjectIcon} size={16} type="material" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-13 font-semibold text-primary">{project?.name}</span>
          <span className="block truncate text-11 text-tertiary">{project?.identifier}</span>
        </span>
      </span>
    );
  };

  return (
    <CustomSearchSelect
      className="mb-2"
      value={projectId}
      onChange={onChange}
      options={joinedProjectIds.map((id) => {
        const project = getPartialProjectById(id);
        return { value: id, query: `${project?.name} ${project?.identifier}`, content: renderProject(id) };
      })}
      customButton={
        <>
          <span className="sr-only">Change project</span>
          {renderProject(projectId)}
          <ChevronsUpDown className="size-4 shrink-0 text-tertiary" />
        </>
      }
      customButtonClassName="rounded-lg border border-subtle bg-layer-1 p-2"
      maxHeight="xl"
      // Above the phone settings menu (z-50), with a roomier search box and rows than the shared default.
      optionsClassName="z-60 w-72 rounded-lg shadow-raised-200 [&_[role=option]]:rounded-md [&_[role=option]]:p-2 [&_input]:py-2 [&_input]:text-13"
    />
  );
});
