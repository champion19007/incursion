// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@incursion/utils";
import { takeDraft, type TEmailList } from "@/lib/email-list";

type Props = {
  label: string;
  hint: string;
  value: TEmailList;
  onChange: (value: TEmailList) => void;
  disabled?: boolean;
};

/** One field for any number of addresses: each becomes a chip on Enter, a comma, a space or a paste. */
export function EmailsInput({ label, hint, value, onChange, disabled }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // Not while they are still typing an address: only once they have moved on from it.
  const [isLeft, setIsLeft] = useState(false);
  const take = (draft: string) => onChange(takeDraft({ emails: value.emails, draft }));
  const hasError = isLeft && value.draft !== "";

  return (
    <div>
      <label htmlFor={id} className="text-13 font-semibold text-primary">
        {label}
      </label>
      <div
        className={cn(
          "mt-2 flex max-h-44 min-h-11 cursor-text flex-wrap items-center gap-1.5 overflow-y-auto rounded-lg border bg-layer-1 p-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-strong",
          hasError ? "border-danger-strong" : "border-subtle-1"
        )}
      >
        {value.emails.map((email) => (
          <span
            key={email}
            className="flex h-7 max-w-full items-center gap-1 rounded-md border border-subtle bg-surface-1 pr-1 pl-2.5 text-13 text-primary"
          >
            <span className="truncate">{email}</span>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${email}`}
              onClick={() => {
                onChange({ ...value, emails: value.emails.filter((one) => one !== email) });
                input.current?.focus();
              }}
              className="grid size-5 shrink-0 place-items-center rounded text-tertiary hover:bg-layer-1-hover hover:text-primary"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={disabled}
          value={value.draft}
          placeholder={value.emails.length === 0 ? "name@company.com" : ""}
          aria-invalid={hasError}
          aria-describedby={`${id}-hint`}
          onFocus={() => setIsLeft(false)}
          onBlur={() => {
            setIsLeft(true);
            take(value.draft);
          }}
          onChange={(event) => {
            const draft = event.target.value;
            // A separator after a whole address ends it; one in the middle of a name does not.
            if (/[,;\s]$/.test(draft) && takeDraft({ emails: [], draft }).draft === "") take(draft);
            else onChange({ ...value, draft });
          }}
          onPaste={(event) => {
            event.preventDefault();
            take(`${value.draft}${event.clipboardData.getData("text")}`);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && value.draft.trim() !== "") {
              event.preventDefault();
              setIsLeft(true);
              take(value.draft);
            }
            if (event.key === "Backspace" && value.draft === "" && value.emails.length > 0)
              onChange({ ...value, emails: value.emails.slice(0, -1) });
          }}
          className="h-7 min-w-44 flex-1 bg-transparent px-1.5 text-14 text-primary outline-none placeholder:text-placeholder max-md:text-16"
        />
      </div>
      <p
        id={`${id}-hint`}
        className={cn("mt-1.5 text-12 leading-5", hasError ? "text-danger-primary" : "text-tertiary")}
      >
        {hasError ? `“${value.draft}” is not an email address. Correct it or clear it.` : hint}
      </p>
    </div>
  );
}
