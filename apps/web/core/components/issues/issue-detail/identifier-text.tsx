/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { setToast, TOAST_TYPE } from "@plane/propel/toast";
import { Tooltip } from "@plane/propel/tooltip";
import type { TIdentifierTextProps, TIdentifierTextVariant, TIssueIdentifierSize } from "@plane/types";
import { cn } from "@plane/utils";

const SIZE_MAP: Record<TIssueIdentifierSize, string> = {
  xs: "px-1.5 py-0.5 text-[11px] leading-4",
  sm: "px-2 py-0.5 text-[11px] leading-4",
  md: "px-2 py-0.5 text-12 leading-4",
  lg: "px-2.5 py-0.5 text-12 leading-4",
};

const VARIANT_MAP: Record<TIdentifierTextVariant, string> = {
  default: "bg-layer-1 text-secondary",
  secondary: "bg-layer-1 text-secondary",
  tertiary: "bg-layer-1 text-secondary",
  primary: "bg-layer-2 text-primary",
  "primary-subtle": "bg-layer-1 text-primary/80",
  success: "bg-success-subtle text-success-primary",
};

export function IdentifierText(props: TIdentifierTextProps) {
  const { identifier, enableClickToCopyIdentifier = false, size = "lg", variant = "default" } = props;
  // handlers
  const handleCopyIssueIdentifier = () => {
    if (enableClickToCopyIdentifier) {
      navigator.clipboard
        .writeText(identifier)
        .then(() => {
          setToast({
            type: TOAST_TYPE.SUCCESS,
            title: "Work item ID copied to clipboard",
          });
          return;
        })
        .catch(() => {
          console.error("Failed to copy work item ID");
        });
    }
  };

  const textSizeClassName = SIZE_MAP[size];
  const variantClassName = VARIANT_MAP[variant];

  return (
    <Tooltip tooltipContent="Click to copy" disabled={!enableClickToCopyIdentifier} position="top">
      <button
        type="button"
        className={cn(
          "inline-flex items-center rounded-full font-code font-medium whitespace-nowrap",
          textSizeClassName,
          variantClassName,
          {
            "cursor-pointer hover:bg-layer-1-hover": enableClickToCopyIdentifier,
          }
        )}
        onClick={handleCopyIssueIdentifier}
        disabled={!enableClickToCopyIdentifier}
      >
        {identifier}
      </button>
    </Tooltip>
  );
}
