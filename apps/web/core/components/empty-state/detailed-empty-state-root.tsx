/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
// ui
import { Button } from "@incursion/propel/button";
import { getDetailedAsset } from "@incursion/propel/empty-state";
import type { DetailedAssetType } from "@incursion/propel/empty-state";
// utils
import { cn } from "@incursion/utils";

type EmptyStateSize = "sm" | "base" | "lg";

type ButtonConfig = {
  text: string;
  prependIcon?: React.ReactElement;
  appendIcon?: React.ReactElement;
  onClick?: () => void;
  disabled?: boolean;
};

type Props = {
  title: string;
  description?: string;
  assetKey?: DetailedAssetType;
  size?: EmptyStateSize;
  primaryButton?: ButtonConfig;
  secondaryButton?: ButtonConfig;
  customPrimaryButton?: React.ReactNode;
  customSecondaryButton?: React.ReactNode;
  className?: string;
};

function CustomButton({
  config,
  variant,
  size,
}: {
  config: ButtonConfig;
  variant: "primary" | "secondary";
  size: EmptyStateSize;
}) {
  return (
    <Button
      variant={variant}
      size={size}
      onClick={config.onClick}
      prependIcon={config.prependIcon}
      appendIcon={config.appendIcon}
      disabled={config.disabled}
    >
      {config.text}
    </Button>
  );
}

export const DetailedEmptyState = observer(function DetailedEmptyState(props: Props) {
  const {
    title,
    description,
    size = "lg",
    primaryButton,
    secondaryButton,
    customPrimaryButton,
    customSecondaryButton,
    assetKey,
    className,
  } = props;

  const hasButtons = primaryButton || secondaryButton || customPrimaryButton || customSecondaryButton;

  return (
    <div
      className={cn(
        "flex min-h-full min-w-full items-center justify-center overflow-y-auto px-5 py-10 md:px-20",
        className
      )}
    >
      <div className="flex w-full max-w-[25rem] flex-col items-center gap-4 text-center">
        {assetKey && getDetailedAsset(assetKey)}
        <div className="flex shrink-0 flex-col gap-1">
          <h3 className={cn("text-16 leading-7 font-semibold text-primary", { "font-medium": !description })}>
            {title}
          </h3>
          {description && <p className="text-13 text-tertiary">{description}</p>}
        </div>

        {hasButtons && (
          <div className="relative flex flex-shrink-0 items-center gap-2">
            {/* primary button */}
            {customPrimaryButton ??
              (primaryButton?.text && <CustomButton config={primaryButton} variant="primary" size={size} />)}
            {/* secondary button */}
            {customSecondaryButton ??
              (secondaryButton?.text && <CustomButton config={secondaryButton} variant="secondary" size={size} />)}
          </div>
        )}
      </div>
    </div>
  );
});
