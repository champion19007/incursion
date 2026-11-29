/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Button } from "@plane/propel/button";
import { Checkbox, EModalWidth, ModalCore } from "@plane/ui";
import { HOME_PANELS, type THomePanel } from "../../panels";

export type TProps = {
  isModalOpen: boolean;
  handleOnClose: () => void;
  shown: THomePanel[];
  onToggle: (panel: THomePanel) => void;
};

/** Customize Home: a checkbox for every panel. Opened from Home's Customize and Manage widgets buttons. */
export function ManageWidgetsModal({ isModalOpen, handleOnClose, shown, onToggle }: TProps) {
  return (
    <ModalCore isOpen={isModalOpen} handleClose={handleOnClose} width={EModalWidth.SM}>
      <div className="p-4">
        <h3 className="text-16 font-medium text-primary">Customize Home</h3>
        <p className="mt-1 text-13 text-tertiary">Choose the panels you see here. Saved for you in this workspace.</p>
        <ul className="my-3 flex flex-col">
          {HOME_PANELS.map((panel) => (
            <li key={panel.key}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-13 text-primary hover:bg-layer-transparent-hover">
                <Checkbox checked={shown.includes(panel.key)} onChange={() => onToggle(panel.key)} />
                {panel.label}
              </label>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={handleOnClose}>
            Done
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}
