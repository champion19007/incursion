/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { Dispatch, SetStateAction } from "react";
import { useRef, useState } from "react";
import { Rows3 } from "lucide-react";
import { useOutsideClickDetector } from "@incursion/hooks";
import { EditIcon, CloseIcon } from "@incursion/propel/icons";
import type { ISection } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
// components
import type { TSectionOperationsCallbacks } from "./create-update-section-inline";
import { CreateUpdateSectionInline } from "./create-update-section-inline";

type Props = {
  section: ISection;
  handleSectionDelete: (section: ISection) => void;
  setIsUpdating: Dispatch<SetStateAction<boolean>>;
  sectionOperationsCallbacks: TSectionOperationsCallbacks;
  isEditable?: boolean;
};

export function SectionItem(props: Props) {
  const { section, setIsUpdating, handleSectionDelete, sectionOperationsCallbacks, isEditable = false } = props;
  // states
  const [isEditSectionForm, setEditSectionForm] = useState(false);
  const [isMenuActive, setIsMenuActive] = useState(false);
  // refs
  const actionSectionRef = useRef<HTMLDivElement | null>(null);

  useOutsideClickDetector(actionSectionRef, () => setIsMenuActive(false));

  return (
    <div className="group relative flex items-center justify-between gap-2 rounded-sm border-[0.5px] border-subtle bg-surface-1 px-1 py-3">
      {isEditSectionForm ? (
        <CreateUpdateSectionInline
          sectionForm={isEditSectionForm}
          setSectionForm={setEditSectionForm}
          isUpdating
          sectionToUpdate={section}
          sectionOperationsCallbacks={sectionOperationsCallbacks}
          onClose={() => {
            setEditSectionForm(false);
            setIsUpdating(false);
          }}
        />
      ) : (
        <>
          <div className="flex items-center gap-3 pl-1.5">
            <Rows3 className="size-3.5 flex-shrink-0 text-tertiary" />
            <h6 className="text-13">{section.name}</h6>
          </div>

          {isEditable && (
            <div
              ref={actionSectionRef}
              className={`flex items-center gap-2 px-2 ${
                isMenuActive ? "opacity-100" : "opacity-0 group-hover:pointer-events-auto group-hover:opacity-100"
              }`}
            >
              <CustomMenu ellipsis menuButtonOnClick={() => setIsMenuActive(!isMenuActive)} useCaptureForOutsideClick>
                <CustomMenu.MenuItem
                  onClick={() => {
                    setEditSectionForm(true);
                    setIsUpdating(true);
                  }}
                >
                  <span className="flex items-center justify-start gap-2">
                    <EditIcon className="size-4" />
                    <span>Edit section</span>
                  </span>
                </CustomMenu.MenuItem>
              </CustomMenu>
              <div className="py-0.5">
                <button
                  type="button"
                  aria-label={`Delete ${section.name}`}
                  className="flex size-5 items-center justify-center rounded-sm hover:bg-layer-1"
                  onClick={() => handleSectionDelete(section)}
                >
                  <CloseIcon className="size-3.5 flex-shrink-0 text-tertiary" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
