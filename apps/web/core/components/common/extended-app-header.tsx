/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";

// The button that reopens a collapsed sidebar lives in the top bar (top-navigation-root.tsx), which every
// page has; it used to sit here and was missing on pages without this header, such as Home.
export function ExtendedAppHeader(props: { header: ReactNode }) {
  return <div className="w-full">{props.header}</div>;
}
