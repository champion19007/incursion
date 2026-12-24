/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { cn } from "@plane/utils";

type Props = {
  className?: string;
  control?: React.ReactNode;
  description?: React.ReactNode;
  title: React.ReactNode;
};

/** One setting: what it is on the left, its control on the right. Rows sit in a SettingsSection. */
export function SettingsControlItem(props: Props) {
  const { className, control, description, title } = props;

  return (
    <div
      className={cn("flex w-full items-center justify-between gap-4 px-4 py-3.5 max-sm:flex-wrap md:gap-8", className)}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <h4 className="text-13 font-medium text-primary">{title}</h4>
        {description && <div className="text-12 text-tertiary">{description}</div>}
      </div>
      {control && <div className="shrink-0">{control}</div>}
    </div>
  );
}
