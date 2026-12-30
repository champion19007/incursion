/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
// helpers
import { getButtonStyling } from "@plane/propel/button";
import { cn } from "@plane/utils";

type Props = {
  icon: React.ReactNode;
  title: string;
  disabled?: boolean;
};

export function IssueDetailWidgetButton(props: Props) {
  const { icon, title, disabled = false } = props;
  return (
    // Quiet, as in Linear: no outline until hovered, so the row reads as tools, not content.
    <span
      className={cn(getButtonStyling("ghost", "base"), "text-secondary hover:text-primary", { "opacity-50": disabled })}
    >
      {icon}
      <span className="text-13">{title}</span>
    </span>
  );
}
