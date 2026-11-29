/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IPowerKCommandRegistry } from "./registry";
import { getShortcutMode } from "./shortcut-mode";
import type { TShortcutMode } from "./shortcut-mode";
import type { TPowerKCommandConfig, TPowerKContext } from "./types";

/**
 * Formats a keyboard event into a modifier shortcut string
 * e.g., "cmd+k", "cmd+shift+,", "cmd+delete"
 */
export function formatModifierShortcut(e: KeyboardEvent): string {
  const parts: string[] = [];

  if (e.ctrlKey || e.metaKey) parts.push("cmd");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey) parts.push("shift");

  const key = e.key.toLowerCase();
  parts.push(key === " " ? "space" : key);

  return parts.join("+");
}

/**
 * Checks if the event target is a typing-focused element
 */
export function isTypingInInput(target: EventTarget | null): boolean {
  if (!target) return false;

  const targetAny = target as unknown as {
    tagName?: string;
    classList?: { contains: (cls: string) => boolean };
    getAttribute?: (attr: string) => string | null;
  };
  const tag = typeof targetAny.tagName === "string" ? targetAny.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;

  if (targetAny.classList?.contains?.("ProseMirror")) return true;
  if (targetAny.getAttribute?.("contenteditable") === "true") return true;

  return false;
}

/**
 * Global shortcut handler
 * Handles all keyboard shortcuts: single keys, sequences, and modifiers
 */
export class ShortcutHandler {
  private sequence = "";
  private sequenceTimeout: ReturnType<typeof setTimeout> | null = null;
  private registry: IPowerKCommandRegistry;
  private getContext: () => TPowerKContext;
  private openPalette: () => void;
  private getMode: () => TShortcutMode;
  private isEnabled = true;
  // "hold" mode: the key held down, whether it was used in a combination, and its own
  // single-key command waiting for the key to be let go.
  private held: string | null = null;
  private chordUsed = false;
  private pendingSingle: TPowerKCommandConfig | null = null;

  constructor(
    registry: IPowerKCommandRegistry,
    getContext: () => TPowerKContext,
    openPalette: () => void,
    getMode: () => TShortcutMode = getShortcutMode
  ) {
    this.registry = registry;
    this.getContext = getContext;
    this.openPalette = openPalette;
    this.getMode = getMode;
  }

  /**
   * Enable/disable the shortcut handler
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
  }

  /**
   * Main keyboard event handler
   */
  handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.isEnabled) return;

    const key = e.key.toLowerCase();
    const isQuestionMark = e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey;
    const hasModifier = Boolean(e.metaKey || e.ctrlKey || e.altKey || (e.shiftKey && !isQuestionMark));

    // Special: Cmd+K or / (when not typing) opens command palette
    if ((e.metaKey || e.ctrlKey) && key === "k") {
      e.preventDefault();
      this.openPalette();
      return;
    }

    // Don't handle shortcuts when typing in inputs (except Cmd+K)
    if (isTypingInInput(e.target)) {
      return;
    }

    // / opens palette / search when not typing in an input
    if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      this.openPalette();
      return;
    }

    // Handle modifier shortcuts (Cmd+Delete, Cmd+Shift+,, etc.)
    if (hasModifier) {
      this.handleModifierShortcut(e);
      return;
    }

    // Handle single key shortcuts and sequences (c, p, gm, op, etc.)
    this.handleKeyOrSequence(e, isQuestionMark ? "?" : key);
  };

  /**
   * Handle modifier shortcuts (Cmd+X, Cmd+Shift+X, etc.)
   */
  private handleModifierShortcut(e: KeyboardEvent): void {
    const shortcut = formatModifierShortcut(e);
    const command = this.registry.findByModifierShortcut(this.getContext(), shortcut);

    if (command && this.canExecuteCommand(command)) {
      e.preventDefault();
      this.executeCommand(command);
    }
  }

  /**
   * Handle single key shortcuts and two-key shortcuts (c, gm, np...). How a two-key shortcut is
   * typed depends on the mode: held together ("hold") or one after the other ("sticky").
   */
  private handleKeyOrSequence(e: KeyboardEvent, key: string): void {
    if (this.getMode() === "hold") this.handleHeldKey(e, key);
    else this.handleStickyKey(e, key);
  }

  /** Hold mode: N held down, then P, runs "np". */
  private handleHeldKey(e: KeyboardEvent, key: string): void {
    if (e.repeat) return; // a held key repeats its keydown
    const ctx = this.getContext();

    if (this.held && this.held !== key) {
      const chord = this.registry.findByKeySequence(ctx, this.held + key);
      if (chord && this.canExecuteCommand(chord)) {
        e.preventDefault();
        this.chordUsed = true;
        this.pendingSingle = null;
        this.executeCommand(chord);
      }
      return;
    }

    this.held = key;
    this.chordUsed = false;
    this.pendingSingle = null;
    const single = this.registry.findByShortcut(ctx, key);
    if (!single || !this.canExecuteCommand(single)) return;
    e.preventDefault();
    // A key that also starts a combination waits until it is let go, so holding it to reach the
    // second key does not run its own command first.
    if (this.startsCombination(key)) this.pendingSingle = single;
    else this.executeCommand(single);
  }

  private startsCombination(key: string): boolean {
    for (const sequence of this.registry.getKeySequenceMap(this.getContext()).keys()) {
      if (sequence.startsWith(key)) return true;
    }
    return false;
  }

  /** Releasing the held key runs its single-key command if no combination used it. */
  handleKeyUp = (e: KeyboardEvent): void => {
    if (!this.held || e.key.toLowerCase() !== this.held) return;
    const pending = !this.chordUsed ? this.pendingSingle : null;
    this.releaseHeld();
    if (pending && this.canExecuteCommand(pending)) this.executeCommand(pending);
  };

  /** Switching windows loses the keyup, so forget the held key. */
  handleBlur = (): void => this.releaseHeld();

  private releaseHeld(): void {
    this.held = null;
    this.chordUsed = false;
    this.pendingSingle = null;
  }

  /** Sticky mode: N, let go, then P within a second, runs "np". */
  private handleStickyKey(e: KeyboardEvent, key: string): void {
    // Add key to sequence
    this.sequence += key;

    // Check if sequence matches a command (e.g., "gm", "op")
    const sequenceCommand = this.registry.findByKeySequence(this.getContext(), this.sequence);
    if (sequenceCommand && this.canExecuteCommand(sequenceCommand)) {
      e.preventDefault();
      this.executeCommand(sequenceCommand);
      this.resetSequence();
      return;
    }

    // If sequence is one character, check for single-key shortcut
    if (this.sequence.length === 1) {
      const singleKeyCommand = this.registry.findByShortcut(this.getContext(), key);
      if (singleKeyCommand && this.canExecuteCommand(singleKeyCommand)) {
        e.preventDefault();
        this.executeCommand(singleKeyCommand);
        this.resetSequence();
        return;
      }
    }

    // Reset sequence after 1 second of no typing
    this.scheduleSequenceReset();
  }

  /**
   * Schedule sequence reset
   */
  private scheduleSequenceReset(): void {
    if (this.sequenceTimeout) {
      clearTimeout(this.sequenceTimeout);
    }

    this.sequenceTimeout = setTimeout(() => {
      this.resetSequence();
    }, 1000);
  }

  /**
   * Reset key sequence
   */
  private resetSequence(): void {
    this.sequence = "";
    if (this.sequenceTimeout) {
      clearTimeout(this.sequenceTimeout);
      this.sequenceTimeout = null;
    }
  }

  /**
   * Check if command can be executed
   */
  private canExecuteCommand(command: TPowerKCommandConfig): boolean {
    const ctx = this.getContext();

    // Check visibility
    if (command.isVisible && !command.isVisible(ctx)) {
      return false;
    }

    // Check enablement
    if (command.isEnabled && !command.isEnabled(ctx)) {
      return false;
    }

    // Check context type requirement
    if ("contextType" in command) {
      if (!ctx.activeContext || ctx.activeContext !== command.contextType) {
        return false;
      }
    }

    return true;
  }

  /**
   * Execute a command
   */
  private executeCommand(command: TPowerKCommandConfig): void {
    const ctx = this.getContext();

    if (command.type === "action") {
      // Direct action
      command.action(ctx);
    } else if (command.type === "change-page") {
      // Opens a selection page - open palette and set active page
      this.openPalette();
      ctx.setActiveCommand(command);
      ctx.setActivePage(command.page);
    }
  }

  /**
   * Cleanup
   */
  destroy(): void {
    this.resetSequence();
    this.releaseHeld();
    this.isEnabled = false;
  }
}
