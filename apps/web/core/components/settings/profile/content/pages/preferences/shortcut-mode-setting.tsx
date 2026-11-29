// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { setShortcutMode, useShortcutMode } from "@/components/power-k/core/shortcut-mode";
import type { TShortcutMode } from "@/components/power-k/core/shortcut-mode";
import { cn } from "@plane/utils";

const OPTIONS: { mode: TShortcutMode; title: string; body: string; keys: [string, string, string] }[] = [
  {
    mode: "hold",
    title: "Hold keys together",
    body: "Hold the first key and press the second, like N + P for a new project.",
    keys: ["N", "+", "P"],
  },
  {
    mode: "sticky",
    title: "Sticky keys",
    body: "Press one key, let go, then press the next within a second. Easier if holding two keys is hard.",
    keys: ["N", "then", "P"],
  },
];

/** Settings › Preferences: how two-key shortcuts are typed on this device. */
export function ShortcutModeSetting() {
  const mode = useShortcutMode();
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-h6-medium text-primary">Keyboard shortcuts</legend>
      <p className="text-13 text-secondary">How to type two-key shortcuts on this device.</p>
      <div className="grid max-w-[640px] grid-cols-1 gap-2 sm:grid-cols-2">
        {OPTIONS.map((option) => (
          <label
            key={option.mode}
            className={cn(
              "flex cursor-pointer flex-col gap-2 rounded-lg border p-3 transition-colors",
              mode === option.mode ? "border-accent-strong bg-accent-subtle" : "border-subtle hover:bg-layer-1-hover"
            )}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name="shortcut-mode"
                checked={mode === option.mode}
                onChange={() => setShortcutMode(option.mode)}
              />
              <span className="text-13 font-bold text-primary">{option.title}</span>
            </span>
            <span className="text-12 leading-5 text-secondary">{option.body}</span>
            <span className="flex items-center gap-1" aria-hidden="true">
              {option.keys.map((key, index) =>
                index === 1 ? (
                  <span key={key} className="text-11 text-placeholder">
                    {key}
                  </span>
                ) : (
                  <kbd
                    key={key}
                    className="inline-flex h-5 items-center rounded-sm border border-strong bg-surface-1 px-1.5 font-code text-10 text-tertiary"
                  >
                    {key}
                  </kbd>
                )
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
