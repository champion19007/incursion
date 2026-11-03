/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
import packageJson from "package.json";

export function WorkspaceEditionBadge() {
  return (
    <span className="px-3 py-2 text-13 text-secondary" title={`Version: v${packageJson.version}`}>
      Qwertyqas Community
    </span>
  );
}
