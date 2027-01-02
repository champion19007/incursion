// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { Tooltip } from "@incursion/propel/tooltip";
import { cn } from "@incursion/utils";
import { CHANGELOG, unseenCount } from "./changelog";

const SEEN_KEY = "qq-whats-new:seen";

const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};

/**
 * "What's new", with a dot until the newest release has been opened on this device. It sits at the foot
 * of the icon rail, and in the workspace bar on phones; each passes its own button and panel classes.
 */
export function WhatsNewButton({ className, panelClassName }: { className: string; panelClassName: string }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string | null>(readSeen);
  const ref = useRef<HTMLDivElement>(null);
  const newest = CHANGELOG[0]?.id ?? null;
  const unseen = unseenCount(CHANGELOG, seen);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && newest) {
      setSeen(newest);
      try {
        localStorage.setItem(SEEN_KEY, newest);
      } catch {
        // Storage refused (private window): the dot comes back next visit.
      }
    }
  };

  return (
    <div ref={ref} className="relative">
      <Tooltip tooltipContent="What's new" position="right" disabled={open}>
        <button
          type="button"
          aria-expanded={open}
          aria-label={unseen > 0 ? `What's new, ${unseen} new` : "What's new"}
          onClick={toggle}
          className={className}
        >
          <Megaphone className="size-4" />
          {unseen > 0 && (
            <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-ember" />
          )}
        </button>
      </Tooltip>
      {open && (
        <div
          className={cn(
            "qq-glass z-30 flex max-h-[70vh] flex-col overflow-hidden rounded-lg border border-subtle bg-surface-1 text-left shadow-raised-200 max-md:rounded-3xl",
            panelClassName
          )}
        >
          <div className="border-b border-subtle px-4 py-3">
            <p className="text-14 font-bold text-primary">What&apos;s new</p>
            <p className="text-12 text-secondary">Updates to Incursion, newest first.</p>
          </div>
          <ol className="flex flex-col gap-4 overflow-y-auto px-4 py-3">
            {CHANGELOG.map((release) => (
              <li key={release.id} className="flex flex-col gap-1.5">
                <p className="text-11 font-semibold tracking-wide text-tertiary uppercase">{release.date}</p>
                <p className="text-13 font-bold text-primary">{release.title}</p>
                <ul className="flex list-disc flex-col gap-1 pl-4 text-13 leading-5 text-secondary">
                  {release.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
