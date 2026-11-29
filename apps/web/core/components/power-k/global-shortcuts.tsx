/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import {
  moveWorkItemFocus,
  openPointedWorkItem,
  pointedWorkItem,
  togglePointedSelection,
} from "./core/work-item-target";
import { isTypingInInput } from "./core/shortcut-handler";
import { useEffect, useRef } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// hooks
import { usePowerK } from "@/hooks/store/use-power-k";
// local imports
import { detectContextFromURL } from "./core/context-detector";
import { ShortcutHandler } from "./core/shortcut-handler";
import type { TPowerKCommandConfig, TPowerKContext } from "./core/types";
import { ShortcutsModal } from "./ui/modal/shortcuts-root";

type GlobalShortcutsProps = {
  context: TPowerKContext;
  commands: TPowerKCommandConfig[];
};

/**
 * Global shortcuts component - sets up keyboard listeners and context detection
 * Should be mounted once at the app root level
 */
export const GlobalShortcutsProvider = observer(function GlobalShortcutsProvider(props: GlobalShortcutsProps) {
  const { context, commands } = props;
  // router
  const params = useParams();
  // store hooks
  const { commandRegistry, isShortcutsListModalOpen, setActiveContext, togglePowerKModal, toggleShortcutsListModal } =
    usePowerK();

  // Detect context from URL and update store. Outside a work item's own page, the work item keys
  // still act on the open peek or the row last pointed at (as in Linear).
  const { peekIssue } = useIssueDetail();
  const pointed = pointedWorkItem();
  useEffect(() => {
    const detected = detectContextFromURL(params) ?? (peekIssue?.issueId || pointed ? "work-item" : null);
    setActiveContext(detected);
  }, [params, setActiveContext, peekIssue?.issueId, pointed]);

  // J/K move through the work items on screen, Enter opens the highlighted one, X selects it (Linear).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isTypingInInput(event.target)) return;
      if (document.querySelector('[role="dialog"]:not([style*="display: none"]) input:focus')) return;
      const key = event.key.toLowerCase();
      // Enter and X act on the highlight only when nothing else (a button, a menu) has focus.
      const free = document.activeElement === document.body || !!document.activeElement?.closest('[id^="issue-"]');
      const highlighted = free && !!document.querySelector("[data-keyboard-focus]");
      const handled =
        key === "j"
          ? moveWorkItemFocus(1)
          : key === "k"
            ? moveWorkItemFocus(-1)
            : key === "enter" && highlighted
              ? openPointedWorkItem()
              : key === "x" && highlighted
                ? togglePointedSelection()
                : false;
      if (handled) event.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Register commands on mount
  useEffect(() => {
    commandRegistry.clear();
    commandRegistry.registerMultiple(commands);
  }, [commandRegistry, commands]);

  // Store context in ref to avoid recreation on context changes
  const contextRef = useRef(context);
  useEffect(() => {
    contextRef.current = context;
  }, [context]);

  // Store handler in ref to avoid recreation on context changes
  const handlerRef = useRef<ShortcutHandler | null>(null);

  // Setup global shortcut handler - only recreate when commandRegistry or togglePowerKModal changes
  useEffect(() => {
    // Clean up previous handler if it exists
    if (handlerRef.current) {
      document.removeEventListener("keydown", handlerRef.current.handleKeyDown);
      document.removeEventListener("keyup", handlerRef.current.handleKeyUp);
      window.removeEventListener("blur", handlerRef.current.handleBlur);
      handlerRef.current.destroy();
    }

    // Create new handler with function that reads from ref
    handlerRef.current = new ShortcutHandler(
      commandRegistry,
      () => contextRef.current,
      () => togglePowerKModal(true)
    );

    document.addEventListener("keydown", handlerRef.current.handleKeyDown);
    // Key releases matter for held combinations (N + P); see shortcut-mode.ts.
    document.addEventListener("keyup", handlerRef.current.handleKeyUp);
    window.addEventListener("blur", handlerRef.current.handleBlur);

    return () => {
      if (handlerRef.current) {
        document.removeEventListener("keydown", handlerRef.current.handleKeyDown);
        document.removeEventListener("keyup", handlerRef.current.handleKeyUp);
        window.removeEventListener("blur", handlerRef.current.handleBlur);
        handlerRef.current.destroy();
        handlerRef.current = null;
      }
    };
  }, [commandRegistry, togglePowerKModal]);

  return <ShortcutsModal isOpen={isShortcutsListModalOpen} onClose={() => toggleShortcutsListModal(false)} />;
});
