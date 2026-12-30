/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { addressFiles, canOpenAfterReload, workspacePageFiles } from "./preload-pages";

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

const manifest = {
  routes: {
    root: { id: "root", path: "", module: "/root.js" },
    app: { id: "app", parentId: "root", module: "/app.js" },
    home: { id: "home", parentId: "app", index: true, module: "/home.js" },
    workspace: { id: "workspace", parentId: "app", path: ":workspaceSlug", module: "/workspace.js" },
    cycles: { id: "cycles", parentId: "workspace", path: "cycles", module: "/cycles.js" },
    missing: { id: "missing", parentId: "root", path: "*", module: "/missing.js" },
  },
};

describe("addressFiles", () => {
  it("lists the layouts and the page at an address", () => {
    expect(addressFiles(manifest, "/")).toEqual(["/root.js", "/app.js", "/home.js"]);
    expect(addressFiles(manifest, "/acme/cycles/")).toEqual(["/root.js", "/app.js", "/workspace.js", "/cycles.js"]);
    expect(addressFiles(manifest, "/a/b/c")).toEqual(["/root.js", "/missing.js"]);
    expect(addressFiles(undefined, "/")).toEqual([]);
  });

  it("adds the files those need when asked", () => {
    const routes = { root: { id: "root", path: "", module: "/root.js", imports: ["/shared.js"] } };
    expect(addressFiles({ routes }, "/")).toEqual(["/root.js"]);
    expect(addressFiles({ routes }, "/", true)).toEqual(["/root.js", "/shared.js"]);
  });
});

describe("canOpenAfterReload", () => {
  afterEach(() => vi.unstubAllGlobals());
  const open = (type: string, module: string) => {
    vi.stubGlobal("performance", { getEntriesByType: () => [{ type }] });
    vi.stubGlobal("window", {
      __reactRouterManifest: { routes: { root: { id: "root", path: "", module } } },
      location: { pathname: "/" },
    });
    return canOpenAfterReload();
  };

  it("stops only a reloaded page whose files can't be loaded", async () => {
    expect(await open("reload", "data:text/javascript,throw new Error('gone')")).toBe(false);
    expect(await open("reload", "data:text/javascript,export default 1")).toBe(true);
    expect(await open("navigate", "data:text/javascript,throw new Error('gone')")).toBe(true);
  });
});
