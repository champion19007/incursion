/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export function AppLoader() {
  return (
    <div className="relative flex h-screen w-full items-center justify-center gap-3 bg-canvas" role="status">
      <span
        className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        aria-hidden="true"
      />
      <span>Loading Incursion…</span>
    </div>
  );
}
