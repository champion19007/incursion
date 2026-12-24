/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { workspacePageFiles } from "./preload-pages";

describe("workspacePageFiles", () => {
  it("lists each workspace page's files once and leaves other pages out", () => {
    const files = workspacePageFiles({
      routes: {
        home: { id: "(all)/[workspaceSlug]/page", module: "/a.js", imports: ["/shared.js"] },
        cycles: { id: "(all)/[workspaceSlug]/cycles/page", module: "/b.js", imports: ["/shared.js"] },
        signUp: { id: "(all)/sign-up/page", module: "/c.js" },
      },
    });
    expect(files).toEqual(["/a.js", "/shared.js", "/b.js"]);
  });

  it("does nothing without a manifest", () => {
    expect(workspacePageFiles(undefined)).toEqual([]);
  });
});
