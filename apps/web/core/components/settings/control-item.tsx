/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { cn } from "@incursion/utils";

type Props = {
  className?: string;
  control?: React.ReactNode;
  description?: React.ReactNode;
  title: React.ReactNode;
  /** The control is one switch: clicking anywhere on the row flips it, and the title names it. */
  toggle?: boolean;
};

/** One setting: what it is on the left, its control on the right. Rows sit in a SettingsSection. */
export function SettingsControlItem(props: Props) {
  const { className, control, description, title, toggle } = props;
  const Row = toggle ? "label" : "div";

  return (
    <Row
      className={cn(
        "flex w-full items-center justify-between gap-4 px-4 py-4 md:gap-8",
        toggle
          ? "transition-colors first:rounded-t-xl last:rounded-b-xl has-[button:enabled]:cursor-pointer has-[button:enabled]:hover:bg-layer-transparent-hover"
          : "max-sm:flex-wrap",
        className
      )}
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-14 font-medium text-primary">{title}</span>
        {description && <span className="max-w-xl text-13 leading-5 text-pretty text-secondary">{description}</span>}
      </span>
      {control && <span className="shrink-0">{control}</span>}
    </Row>
  );
}
