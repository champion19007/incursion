/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

//
import { forwardRef } from "react";
import { cn } from "@incursion/utils";

type TCountChip = {
  count: string | number;
  className?: string;
};

export const CountChip = forwardRef<HTMLDivElement, TCountChip>(function CountChip(props, ref) {
  // The rest is what a tooltip around the chip puts on it.
  const { count, className = "", ...rest } = props;

  return (
    <div
      ref={ref}
      {...rest}
      className={cn(
        "relative flex flex-shrink-0 items-center justify-center rounded-xl bg-accent-subtle px-2.5 py-0.5 text-caption-sm-semibold text-accent-primary",
        className
      )}
    >
      {count}
    </div>
  );
});
