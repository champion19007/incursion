/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { EmptyStateDetailed } from "@incursion/propel/empty-state";
import type { ISection } from "@incursion/types";
import { Loader } from "@incursion/ui";
// hooks
import { useSection } from "@/hooks/store/use-section";
import { useUserPermissions } from "@/hooks/store/user";
// local imports
import { SettingsHeading } from "../settings/heading";
import { SETTINGS_CARD } from "../settings/section";
import type { TSectionOperationsCallbacks } from "./create-update-section-inline";
import { CreateUpdateSectionInline } from "./create-update-section-inline";
import { DeleteSectionModal } from "./delete-section-modal";
import { SectionItem } from "./section-item";

export const ProjectSettingsSectionList = observer(function ProjectSettingsSectionList() {
  // router
  const { workspaceSlug, projectId } = useParams();
  // refs
  const scrollToRef = useRef<HTMLDivElement>(null);
  // states
  const [showSectionForm, setShowSectionForm] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [selectDeleteSection, setSelectDeleteSection] = useState<ISection | null>(null);
  // store hooks
  const { projectSections, createSection, updateSection } = useSection();
  const { allowPermissions } = useUserPermissions();
  // derived values
  const isEditable = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT);
  const sectionOperationsCallbacks: TSectionOperationsCallbacks = {
    createSection: (data) => createSection(workspaceSlug?.toString(), projectId?.toString(), data),
    updateSection: (sectionId, data) =>
      updateSection(workspaceSlug?.toString(), projectId?.toString(), sectionId, data),
  };

  const newSection = () => {
    setIsUpdating(false);
    setShowSectionForm(true);
  };

  return (
    <>
      <DeleteSectionModal
        isOpen={!!selectDeleteSection}
        data={selectDeleteSection ?? null}
        onClose={() => setSelectDeleteSection(null)}
      />
      <SettingsHeading
        title="Sections"
        description="Group work items your own way, such as Design, Build and Launch. Set a work item's section on its page, then group the list or board by section under Display."
        control={
          isEditable && (
            <Button variant="primary" size="lg" onClick={newSection}>
              Add section
            </Button>
          )
        }
      />
      <div className="mt-6 w-full space-y-2">
        {showSectionForm && (
          <div className="w-full rounded-sm border border-subtle px-3.5 py-2">
            <CreateUpdateSectionInline
              sectionForm={showSectionForm}
              setSectionForm={setShowSectionForm}
              isUpdating={isUpdating}
              sectionOperationsCallbacks={sectionOperationsCallbacks}
              ref={scrollToRef}
              onClose={() => {
                setShowSectionForm(false);
                setIsUpdating(false);
              }}
            />
          </div>
        )}
        {projectSections ? (
          projectSections.length === 0 && !showSectionForm ? (
            <EmptyStateDetailed
              assetKey="work-item"
              title="No sections yet"
              description="Add one, and work items get a Section field."
              rootClassName={`${SETTINGS_CARD} py-10`}
            />
          ) : (
            projectSections.map((section) => (
              <SectionItem
                key={section.id}
                section={section}
                setIsUpdating={setIsUpdating}
                handleSectionDelete={(s) => setSelectDeleteSection(s)}
                sectionOperationsCallbacks={sectionOperationsCallbacks}
                isEditable={isEditable}
              />
            ))
          )
        ) : (
          !showSectionForm && (
            <Loader className="space-y-5">
              <Loader.Item height="42px" />
              <Loader.Item height="42px" />
              <Loader.Item height="42px" />
            </Loader>
          )
        )}
      </div>
    </>
  );
});
