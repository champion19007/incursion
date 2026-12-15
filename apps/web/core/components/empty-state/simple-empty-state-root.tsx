/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// utils
import { cn } from "@plane/utils";

type EmptyStateSize = "sm" | "lg";

type Props = {
  title: string;
  description?: string;
  assetPath?: string;
  size?: EmptyStateSize;
};

const sizeConfig = {
  sm: {
    container: "size-24",
    dimensions: 78,
  },
  lg: {
    container: "size-28",
    dimensions: 96,
  },
} as const;

const getTitleClassName = (hasDescription: boolean) =>
  cn("font-heading font-semibold whitespace-pre-line", {
    "text-14 text-secondary": !hasDescription,
    "text-18 text-primary": hasDescription,
  });

export const SimpleEmptyState = observer(function SimpleEmptyState(props: Props) {
  const { title, description, size = "sm", assetPath } = props;

  return (
    <div className="flex flex-col items-center gap-2.5 text-center">
      {assetPath && (
        <div className={sizeConfig[size].container}>
          <img src={assetPath} alt={title} className="h-full w-full object-contain" />
        </div>
      )}

      <h3 className={getTitleClassName(!!description)}>{title}</h3>

      {description && (
        <p className="max-w-sm text-14 leading-relaxed whitespace-pre-line text-secondary">{description}</p>
      )}
    </div>
  );
});
