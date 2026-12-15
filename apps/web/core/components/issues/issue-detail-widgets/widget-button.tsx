/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
// helpers
import { Button } from "@plane/propel/button";

type Props = {
  icon: React.ReactNode;
  title: string;
  disabled?: boolean;
};

export function IssueDetailWidgetButton(props: Props) {
  const { icon, title, disabled = false } = props;
  return (
    <Button
      variant="ghost"
      disabled={disabled}
      size="lg"
      className="rounded-[10px] border border-dashed border-strong bg-surface-1/60 hover:bg-surface-1"
    >
      {icon}
      <span className="text-body-xs-medium">{title}</span>
    </Button>
  );
}
