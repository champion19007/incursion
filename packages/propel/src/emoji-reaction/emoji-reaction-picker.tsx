/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { EmojiRoot } from "../emoji-icon-picker/emoji/emoji";
import { emojiToString } from "../emoji-icon-picker/helper";
import { getIconButtonStyling } from "../icon-button";
import { AddReactionIcon } from "../icons";
import { Popover } from "../popover";

/** The "Add reaction" button and the emoji list it opens. */
export function EmojiReactionPicker({ onChange }: { onChange: (emoji: string) => void }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Button aria-label="Add reaction" title="Add reaction" className={getIconButtonStyling("ghost", "sm")}>
        <AddReactionIcon className="size-3.5" />
      </Popover.Button>
      <Popover.Panel
        positionerClassName="z-50"
        className="w-80 overflow-hidden rounded-md border-[0.5px] border-strong bg-surface-1"
        side="bottom"
        align="start"
        sideOffset={8}
        data-prevent-outside-click="true"
      >
        <div className="h-80 overflow-hidden overflow-y-auto">
          <EmojiRoot
            onChange={(value: string) => {
              onChange(emojiToString(value));
              setIsOpen(false);
            }}
            searchPlaceholder="Search"
            searchDisabled={false}
          />
        </div>
      </Popover.Panel>
    </Popover>
  );
}
