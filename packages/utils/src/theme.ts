// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import chroma, { contrast, valid } from "chroma-js";

type TMode = "light" | "dark";

/** The built-in themes' grey steps (packages/tailwind-config/variables.css): each text step reads on each surface. */
const NEUTRAL_LIGHTNESS: Record<TMode, Record<string, number>> = {
  light: {
    white: 1,
    100: 0.985,
    200: 0.97,
    300: 0.956,
    400: 0.929,
    500: 0.902,
    600: 0.86,
    700: 0.789,
    800: 0.65,
    900: 0.53,
    1000: 0.494,
    1100: 0.382,
    1200: 0.21,
    black: 0.145,
  },
  dark: {
    black: 0.145,
    100: 0.191,
    200: 0.226,
    300: 0.261,
    400: 0.301,
    500: 0.348,
    600: 0.413,
    700: 0.503,
    800: 0.613,
    900: 0.695,
    1000: 0.76,
    1100: 0.876,
    1200: 0.967,
  },
};

const BRAND_LIGHTNESS: Record<TMode, Record<string, number>> = {
  light: { 100: 0.98, 200: 0.96, 300: 0.93, 400: 0.88, 500: 0.8, 600: 0.71, 700: 0.62, 900: 0.47, 1000: 0.39, 1100: 0.3, 1200: 0.23 }, // prettier-ignore
  dark: { 100: 0.23, 200: 0.28, 300: 0.34, 400: 0.64, 500: 0.72, 700: 0.74, 800: 0.82, 900: 0.89, 1000: 0.94, 1100: 0.97, 1200: 0.985 }, // prettier-ignore
};

/** More colour than this in the greys changes how light they look, and text stops being readable. */
const MAX_NEUTRAL_CHROMA = 0.04;
const READABLE = 4.5;

/** The same colour in another lightness. */
const shade = (color: string, lightness: number, maxChroma = Infinity) => {
  const [, c, h] = chroma(color).oklch();
  return chroma.oklch(lightness, Math.min(c, maxChroma), h || 0).hex();
};

/** Black or white, whichever is read more easily on this colour; nothing while the colour is half typed. */
export const readableTextOn = (color: string | undefined): string | undefined =>
  color && valid(color) ? (contrast(color, "#ffffff") >= READABLE ? "#ffffff" : "#0a0a0a") : undefined;

/** The variables of a custom theme: the person's two colours, in the steps of the built-in themes. */
export const customThemeVariables = (brand: string, neutral: string, mode: TMode): Record<string, string> => {
  const variables: Record<string, string> = {};
  for (const [step, lightness] of Object.entries(NEUTRAL_LIGHTNESS[mode]))
    // Close to white there is hardly room for colour: more of it turns into another hue.
    variables[`--neutral-${step}`] = shade(neutral, lightness, Math.min(MAX_NEUTRAL_CHROMA, (1 - lightness) / 3));
  for (const [step, lightness] of Object.entries(BRAND_LIGHTNESS[mode]))
    variables[`--brand-${step}`] = shade(brand, lightness, lightness > 0.35 && lightness < 0.9 ? Infinity : 0.05);

  // The brand colour is also text and buttons, so it moves away from the page until it can be read there.
  const page = variables["--neutral-300"]!;
  const away = mode === "dark" ? 0.01 : -0.01;
  let lightness = Math.min(0.99, Math.max(0.01, chroma(brand).oklch()[0]));
  while (contrast(shade(brand, lightness), page) < READABLE && lightness > 0 && lightness < 1) lightness += away;
  const accent = shade(brand, lightness);
  const onAccent = readableTextOn(accent)!;
  // Hovering moves away from the label's colour, never towards it.
  const hover = onAccent === "#ffffff" ? -0.04 : 0.04;

  for (const name of ["--brand-default", "--bg-accent-primary", "--border-accent-strong", "--ember", "--ember-text"])
    variables[name] = accent;
  variables["--bg-accent-primary-hover"] = variables["--ember-hover"] = shade(accent, lightness + hover);
  variables["--bg-accent-primary-active"] = shade(accent, lightness + 2 * hover);
  variables["--txt-on-accent"] = onAccent;
  return variables;
};

const VARIABLE_NAMES = [
  ...new Set((["light", "dark"] as const).flatMap((mode) => Object.keys(customThemeVariables("#000", "#000", mode)))),
];

/** Goes back to the built-in colours. */
export const clearCustomTheme = (): void => {
  const root = document.documentElement;
  for (const name of VARIABLE_NAMES) root.style.removeProperty(name);
  delete root.dataset.palette;
};

/** Colours the app from two chosen colours, for light or dark. */
export const applyCustomTheme = (brand: string, neutral: string, mode: TMode): void => {
  if (!valid(brand) || !valid(neutral)) return;
  clearCustomTheme();
  const root = document.documentElement;
  for (const [name, value] of Object.entries(customThemeVariables(brand, neutral, mode)))
    root.style.setProperty(name, value);
  // Everything else (status colours, shadows, code) follows the light or dark theme by this mark.
  root.dataset.palette = mode;
};

/** "light" or "dark", whichever a theme is based on; "system" when it is neither. */
export const resolveGeneralTheme = (resolvedTheme: string | undefined) =>
  resolvedTheme?.includes("light") ? "light" : resolvedTheme?.includes("dark") ? "dark" : "system";
