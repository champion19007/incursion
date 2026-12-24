/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { cn } from "@plane/utils";
// local imports
import { SettingsControlItem } from "./control-item";
import { SETTINGS_CARD } from "./section";

/** A setting in a card of its own. */
export function SettingsBoxedControlItem({ className, ...item }: React.ComponentProps<typeof SettingsControlItem>) {
  return (
    <div className={cn(SETTINGS_CARD, className)}>
      <SettingsControlItem {...item} />
    </div>
  );
}
