/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { getCompactAsset } from "@incursion/propel/empty-state";
import type { CompactAssetType } from "@incursion/propel/empty-state";
import { cn } from "@incursion/utils";

type Props = {
  title: string;
  description?: string;
  assetKey?: CompactAssetType;
};

export const SimpleEmptyState = observer(function SimpleEmptyState(props: Props) {
  const { title, description, assetKey } = props;

  return (
    <div className="flex flex-col items-center gap-2.5 text-center">
      {assetKey && getCompactAsset(assetKey)}

      <h3
        className={cn("font-medium whitespace-pre-line", {
          "text-13 text-tertiary": !description,
          "text-14 text-secondary": !!description,
        })}
      >
        {title}
      </h3>

      {description && <p className="text-13 whitespace-pre-line text-tertiary">{description}</p>}
    </div>
  );
});
