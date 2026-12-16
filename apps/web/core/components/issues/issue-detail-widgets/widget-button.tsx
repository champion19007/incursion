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
    // Quiet, as in Linear: no outline until hovered, so the row reads as tools, not content.
    <Button variant="ghost" disabled={disabled} size="base" className="text-secondary hover:text-primary">
      {icon}
      <span className="text-13">{title}</span>
    </Button>
  );
}
