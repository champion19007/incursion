/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import Link from "next/link";
// plane imports
import { cn } from "@plane/utils";

type Props = {
  isActive: boolean;
  label: string;
} & ({ as: "button"; onClick: () => void } | { as: "link"; href: string }) & { iconNode?: React.ReactElement };

export function SettingsSidebarItem(props: Props) {
  const { as, isActive, label } = props;
  // common class
  const className = cn(
    // Shortcut-style row: 28px, bold, no icon; the active row sits on a navy fill.
    "flex h-7 items-center gap-2 rounded-md px-3 text-left text-13 font-bold text-secondary transition-colors",
    {
      "bg-layer-1-hover text-primary": isActive,
      "hover:bg-layer-transparent-hover": !isActive,
    }
  );
  // common content
  const content = (
    <>
      {/* Plain rows like Shortcut's; a project keeps its logo so projects stay easy to tell apart. */}
      {props.iconNode}
      <span className="truncate">{label}</span>
    </>
  );

  if (as === "button") {
    return (
      <button type="button" className={className} onClick={props.onClick}>
        {content}
      </button>
    );
  }

  return (
    <Link className={className} href={props.href}>
      {content}
    </Link>
  );
}
