// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { expect, it } from "vitest";
import { customThemeVariables, getContrastRatio, hexToRgb } from "@incursion/utils";

const COLORS = ["#1a1a1a", "#ffffff", "#000000", "#2563eb", "#ffff00", "#ff0000", "#00ff00", "#00ffff", "#1a1a64", "#808080", "#f2be02"]; // prettier-ignore
const contrast = (a: string, b: string) => getContrastRatio(hexToRgb(a), hexToRgb(b));

it("keeps text readable whatever two colours a custom theme is made of", () => {
  const unreadable: string[] = [];
  for (const mode of ["light", "dark"] as const)
    for (const brand of COLORS)
      for (const neutral of COLORS) {
        const theme = customThemeVariables(brand, neutral, mode);
        const surfaces = mode === "light" ? ["white", "100", "200", "300"] : ["black", "100", "200", "300"];
        const pairs = [
          ...surfaces.flatMap((surface) =>
            ["900", "1000", "1100", "1200"].map((text) => [`--neutral-${text}`, `--neutral-${surface}`])
          ),
          ...surfaces.map((surface) => ["--brand-default", `--neutral-${surface}`]),
          ...["", "-hover", "-active"].map((state) => ["--txt-on-accent", `--bg-accent-primary${state}`]),
        ] as [string, string][];
        for (const [text, surface] of pairs) {
          const ratio = contrast(theme[text]!, theme[surface]!);
          if (ratio < 4.5) unreadable.push(`${mode} ${brand}/${neutral}: ${text} on ${surface} ${ratio.toFixed(2)}`);
        }
      }
  expect(unreadable).toEqual([]);
});
