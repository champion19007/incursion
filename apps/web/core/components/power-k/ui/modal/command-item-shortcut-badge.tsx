/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { useShortcutMode } from "@/components/power-k/core/shortcut-mode";

/**
 * The keys of a shortcut for display, one per key cap: "cmd+shift+," is ["Ctrl", "Shift", ","] on
 * Windows and ["⌘", "⇧", ","] on a Mac. Kept as a list: joining and splitting into characters drew
 * "Shift" as five key caps.
 */
export const formatShortcutForDisplay = (shortcut: string | undefined): string[] | null => {
  if (!shortcut) return null;

  const isMac = typeof window !== "undefined" && navigator.platform.toUpperCase().indexOf("MAC") >= 0;

  const parts = shortcut.split("+").map((part) => {
    const lower = part.toLowerCase().trim();

    // Map to proper symbols
    switch (lower) {
      case "cmd":
      case "meta":
        return isMac ? "⌘" : "Ctrl";
      case "ctrl":
        return isMac ? "⌃" : "Ctrl";
      case "alt":
      case "option":
        return isMac ? "⌥" : "Alt";
      case "shift":
        return isMac ? "⇧" : "Shift";
      case "delete":
      case "backspace":
        return "⌫";
      case "enter":
      case "return":
        return "↵";
      case "space":
        return "Space";
      case "escape":
      case "esc":
        return "Esc";
      case "tab":
        return "Tab";
      case "arrowup":
      case "up":
        return "↑";
      case "arrowdown":
      case "down":
        return "↓";
      case "arrowleft":
      case "left":
        return "←";
      case "arrowright":
      case "right":
        return "→";
      case ",":
        return ",";
      case ".":
        return ".";
      default:
        return part.toUpperCase();
    }
  });

  return parts;
};

export function ShortcutBadge({ shortcut }: { shortcut: string | undefined }) {
  if (!shortcut) return null;

  const formatted = formatShortcutForDisplay(shortcut);

  return (
    <div className="pointer-events-none inline-flex shrink-0 items-center gap-1 font-medium select-none">
      {formatted?.map((key) => (
        <kbd
          key={key}
          className="inline-flex h-5 items-center justify-center rounded-sm border border-strong bg-surface-1 px-1.5 font-code text-10 font-medium text-tertiary"
        >
          {key.length === 1 ? key.toUpperCase() : key}
        </kbd>
      ))}
    </div>
  );
}

/** A two-key shortcut: "N + P" when keys are held together, "N then P" with sticky keys. */
export function KeySequenceBadge({ sequence }: { sequence: string | undefined }) {
  const mode = useShortcutMode();
  if (!sequence) return null;

  const chars = sequence.split("");

  return (
    <div className="pointer-events-none inline-flex shrink-0 items-center gap-1 font-medium select-none">
      {chars.map((char, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- a sequence can repeat a letter ("gg")
        <React.Fragment key={index}>
          <kbd className="inline-flex h-5 items-center justify-center rounded-sm border border-strong bg-surface-1 px-1.5 font-code text-10 font-medium text-tertiary">
            {char.toUpperCase()}
          </kbd>
          {index < chars.length - 1 && (
            <span className="text-10 text-placeholder">{mode === "hold" ? "+" : "then"}</span>
          )}
        </React.Fragment>
      ))}
    </div>
  );
}
