// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { SettingsSection } from "@/components/settings/section";
import { setShortcutMode, useShortcutMode } from "@/components/power-k/core/shortcut-mode";
import type { TShortcutMode } from "@/components/power-k/core/shortcut-mode";
import { cn } from "@incursion/utils";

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
    <SettingsSection
      title="Keyboard shortcuts"
      description="How to type two-key shortcuts on this device."
      card={false}
    >
      <div role="radiogroup" aria-label="Keyboard shortcuts" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {OPTIONS.map((option) => (
          <label
            key={option.mode}
            className={cn(
              "flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors",
              mode === option.mode
                ? "border-accent-strong bg-accent-subtle"
                : "border-subtle bg-layer-2 hover:bg-layer-2-hover"
            )}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name="shortcut-mode"
                checked={mode === option.mode}
                onChange={() => setShortcutMode(option.mode)}
              />
              <span className="text-13 font-semibold text-primary">{option.title}</span>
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
    </SettingsSection>
  );
}
