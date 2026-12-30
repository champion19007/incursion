import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { withEarlyFiles } from "./early-files.mjs";

const home = "(all)/[workspaceSlug]/(projects)/page";
const manifest = (routes) => `window.__reactRouterManifest=${JSON.stringify({ routes })};`;

describe("withEarlyFiles", () => {
  it("asks for Home and its layouts, without what the page already loads", () => {
    const html = withEarlyFiles(
      '<head><link href="/assets/start.js"/></head>',
      manifest({
        root: { module: "/assets/start.js" },
        layout: { module: "/assets/layout.js", imports: ["/assets/shared.js"], parentId: "root" },
        [home]: { module: "/assets/home.js", imports: ["/assets/shared.js", "/assets/start.js"], parentId: "layout" },
        other: { module: "/assets/other.js", parentId: "layout" },
      })
    );
    expect(html).toContain('"home shared layout".split(" ")');
    // Last in the head, or React throws away the page it was sent.
    expect(html).toMatch(/<\/script><\/head>$/);
  });

  it("asks at the addresses the app itself uses, or each would be fetched twice", async () => {
    const html = withEarlyFiles("<head></head>", manifest({ [home]: { module: "/assets/home.js" } }));
    const [, asked] = html.match(/"(\/api[^"]+)"/);
    expect(asked.split(" ")).toEqual(["/api/auth/me", "/api/workspaces", "/api/users/me/data/preferences"]);
    const read = (file) => readFile(new URL(`core/edge/${file}`, import.meta.url), "utf8");
    expect(await read("session.ts")).toMatch(/"\/api\/auth\/me"[^]*"\/api\/workspaces"/);
    expect(await read("preferences.ts")).toMatch(/SERVER_KEY = "preferences"/);
  });

  it("stops the build when Home has moved", () => {
    expect(() => withEarlyFiles("<head></head>", manifest({}))).toThrow("update early-files.mjs");
  });
});
