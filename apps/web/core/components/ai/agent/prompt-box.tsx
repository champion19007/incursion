// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { ArrowUp, Loader2 } from "lucide-react";

/** Where the person types to the agent. Enter sends; Shift+Enter starts a new line. */
export function PromptBox({
  value,
  onChange,
  onSend,
  sending,
  placeholder = "Describe what you need…",
  focusOnMount = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  placeholder?: string;
  focusOnMount?: boolean;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      className="rounded-lg border border-subtle bg-surface-1 p-3 shadow-raised-100 transition-colors focus-within:border-accent-strong"
    >
      <textarea
        rows={3}
        value={value}
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the box is the page's only purpose
        autoFocus={focusOnMount}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSend();
          }
        }}
        placeholder={placeholder}
        aria-label="Message to the agent"
        className="w-full resize-none bg-transparent text-14 leading-relaxed text-primary outline-none placeholder:text-placeholder"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-11 text-tertiary">Enter to send · Shift+Enter for a new line</span>
        <button
          type="submit"
          aria-label="Send"
          disabled={sending || !value.trim()}
          className="inline-flex size-8 items-center justify-center rounded-full bg-accent-primary text-on-color transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
        >
          {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
        </button>
      </div>
    </form>
  );
}
