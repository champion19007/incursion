/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Suspense, useState } from "react";
import type { ReactNode } from "react";

/**
 * Renders a lazily loaded modal only from the first time it opens, so its code (the editor, charts)
 * stays out of the page's first load. It stays mounted afterwards, so closing still animates.
 */
export function OpenedOnce({ open, children }: { open: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return opened ? <Suspense fallback={null}>{children}</Suspense> : null;
}
