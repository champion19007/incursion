/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import type { TPage } from "@plane/types";
import { docsForTab, docsTabOf } from "./docs-data";

const page = (id: string, extra: Partial<TPage> = {}) =>
  ({
    id,
    name: id,
    access: 0,
    owned_by: "me",
    archived_at: null,
    is_favorite: false,
    updated_at: "2026-01-01",
    ...extra,
  }) as unknown as TPage;

const pages = [
  page("public"),
  page("mine-private", { access: 1 }),
  page("shared-with-me", { access: 1, owned_by: "bob" }),
  page("starred", { is_favorite: true, updated_at: new Date("2026-03-01") }),
  page("old", { archived_at: "2026-02-01" }),
];
const names = (tab: Parameters<typeof docsForTab>[1]) => docsForTab(pages, tab, "me").map((p) => p.id);

describe("docsForTab", () => {
  it("keeps archived docs under Archived only", () => {
    expect(names("archived")).toEqual(["old"]);
    expect(names("all")).not.toContain("old");
  });
  it("splits private docs into yours and shared with you", () => {
    expect(names("private")).toEqual(["mine-private"]);
    expect(names("shared")).toEqual(["shared-with-me"]);
  });
  it("lists favourites, and recent newest first", () => {
    expect(names("favorites")).toEqual(["starred"]);
    expect(names("recent")[0]).toBe("starred");
  });
  it("falls back to All for an unknown tab", () => {
    expect(docsTabOf("nope")).toBe("all");
    expect(docsTabOf("shared")).toBe("shared");
  });
});
