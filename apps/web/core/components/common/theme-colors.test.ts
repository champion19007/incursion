// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// The theme drops Tailwind's own palette, so a class like bg-gray-700 paints nothing: white text on it
// vanishes on a light page. Use the theme's names instead (bg-layer-3, text-warning-primary, ...).
const STOCK_COLOR =
  /(?<![\w-])(?:text|bg|border|fill|stroke|ring|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|custom-[a-z]+)-\d+/g;

const repo = join(import.meta.dirname, "../../../../..");
const sources = ["apps/web/core", "apps/web/app", "packages/ui/src", "packages/propel/src", "packages/editor/src"];

it("uses only colours the theme has", () => {
  const dead = sources.flatMap((source) =>
    readdirSync(join(repo, source), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".stories.tsx"))
      .flatMap((file) =>
        (readFileSync(join(repo, source, file), "utf8").match(STOCK_COLOR) ?? []).map((name) => `${file}: ${name}`)
      )
  );
  expect(dead).toEqual([]);
});
