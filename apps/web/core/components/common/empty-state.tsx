/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";

// ui
import { Button } from "@incursion/propel/button";
import { getDetailedAsset } from "@incursion/propel/empty-state";
import type { DetailedAssetType } from "@incursion/propel/empty-state";

type Props = {
  title: string;
  description?: React.ReactNode;
  assetKey: DetailedAssetType;
  primaryButton?: {
    icon?: any;
    text: string;
    onClick: () => void;
  };
  secondaryButton?: React.ReactNode;
  disabled?: boolean;
};

export function EmptyState({ title, description, assetKey, primaryButton, secondaryButton, disabled = false }: Props) {
  return (
    <div className={`flex h-full w-full items-center justify-center`}>
      <div className="flex w-full flex-col items-center text-center">
        {getDetailedAsset(assetKey)}
        <h6 className="mt-4 mb-2 text-16 font-semibold">{title}</h6>
        {description && <p className="mb-6 max-w-sm px-5 text-13 text-tertiary">{description}</p>}
        <div className="flex items-center gap-4">
          {primaryButton && (
            <Button
              variant="primary"
              prependIcon={primaryButton.icon}
              onClick={primaryButton.onClick}
              disabled={disabled}
            >
              {primaryButton.text}
            </Button>
          )}
          {secondaryButton}
        </div>
      </div>
    </div>
  );
}
