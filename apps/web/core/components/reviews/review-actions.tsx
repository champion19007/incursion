// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The bar under a GitHub pull request: where the merge stands, and the buttons to review it and merge it.

import { useState } from "react";
import { Check, CircleCheck, CircleX, MessageCircle } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { setToast, TOAST_TYPE } from "@incursion/propel/toast";
import { EModalWidth, ModalCore } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { agileTextarea } from "@/components/agile/primitives";
import { askGitHub, mergeStanding, type TGitHubReview, type TMethod, type TVerdict } from "./github";
import type { TReview } from "./reviews";

const VERDICTS: { key: TVerdict; title: string; note: string; icon: typeof Check; color: string; done: string }[] = [
  {
    key: "approve",
    title: "Approve",
    note: "It is good to merge.",
    icon: CircleCheck,
    color: "text-success-primary",
    done: "Approved",
  },
  {
    key: "changes",
    title: "Ask for changes",
    note: "Something has to change first.",
    icon: CircleX,
    color: "text-danger-primary",
    done: "Changes requested",
  },
  {
    key: "comment",
    title: "Comment",
    note: "Say something without deciding.",
    icon: MessageCircle,
    color: "text-secondary",
    done: "Comment posted",
  },
];
const METHODS: { key: TMethod; title: string; note: string }[] = [
  { key: "squash", title: "Squash and merge", note: "All its commits become one." },
  { key: "merge", title: "Merge commit", note: "Keeps every commit, and adds one that joins them." },
  { key: "rebase", title: "Rebase and merge", note: "Adds its commits one by one, without a merge commit." },
];

/** One choice of a few, as rows that say what each means. */
function Choices<T extends string>({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: { key: T; title: string; note: string; icon?: typeof Check; color?: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="space-y-1.5">
      {options.map(({ key, title, note, icon: Icon, color }) => (
        <label
          key={key}
          className={cn(
            "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-strong",
            key === value ? "border-strong bg-layer-1" : "border-subtle hover:bg-layer-transparent-hover"
          )}
        >
          <input type="radio" name={name} checked={key === value} onChange={() => onChange(key)} className="sr-only" />
          {Icon && <Icon className={cn("size-5 shrink-0", color)} aria-hidden />}
          <span className="min-w-0 flex-1">
            <span className="block text-13 font-medium text-primary">{title}</span>
            <span className="mt-0.5 block text-12 text-secondary">{note}</span>
          </span>
          <Check className={cn("size-4 shrink-0 text-primary", key !== value && "opacity-0")} aria-hidden />
        </label>
      ))}
    </div>
  );
}

export function ReviewActions({
  address,
  review,
  github,
  onDone,
}: {
  /** This pull request's address on our server. */
  address: string;
  review: TReview;
  github: TGitHubReview;
  onDone: () => void;
}) {
  const [open, setOpen] = useState<"review" | "merge">();
  // The words stay while the dialog slides away.
  const [shown, setShown] = useState<"review" | "merge">("review");
  const [chosen, setVerdict] = useState<TVerdict>();
  const [method, setMethod] = useState<TMethod>(github.merge.methods[0] ?? "merge");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (github.status !== "open") return null;

  const { ready, note } = mergeStanding(github, review.base);
  // GitHub lets nobody approve their own work.
  const verdicts = github.is_mine ? VERDICTS.filter(({ key }) => key === "comment") : VERDICTS;
  const verdict = chosen ?? verdicts[0]!.key;
  const needsWords = verdict !== "approve" && !body.trim();
  const start = (what: "review" | "merge") => {
    setError("");
    setShown(what);
    setOpen(what);
  };
  const close = () => !busy && setOpen(undefined);

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      await askGitHub(
        `${address}/${shown}`,
        shown === "review" ? { verdict, body, commit: github.commit } : { method, commit: github.commit }
      );
      const done = shown === "merge" ? "Merged" : VERDICTS.find(({ key }) => key === verdict)!.done;
      setToast({ type: TOAST_TYPE.SUCCESS, title: done });
      setBody("");
      setOpen(undefined);
      onDone();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    // Above the fade over the phone's bar (navigation/phone-tab-bar.tsx).
    <div className="relative z-[2] flex shrink-0 items-center gap-2 border-t border-subtle bg-surface-1 px-4 py-3">
      <p className="min-w-0 flex-1 text-13 leading-5 text-secondary">{note}</p>
      <Button variant="secondary" size="xl" onClick={() => start("review")}>
        {github.is_mine ? "Comment" : "Review"}
      </Button>
      <Button size="xl" disabled={!ready} onClick={() => start("merge")}>
        Merge
      </Button>
      <ModalCore isOpen={open !== undefined} handleClose={close} width={EModalWidth.LG}>
        <form
          className="p-5 max-md:pt-7"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <h2 className="text-16 font-semibold text-primary">
            {shown === "merge" ? `Merge into ${review.base}` : "Your review"}
          </h2>
          <p className="mt-1 mb-4 text-13 leading-5 break-words text-secondary">{review.title}</p>
          {shown === "merge" ? (
            <Choices
              name="How to merge"
              options={METHODS.filter(({ key }) => github.merge.methods.includes(key))}
              value={method}
              onChange={setMethod}
            />
          ) : (
            <>
              {verdicts.length > 1 && (
                <Choices name="Verdict" options={verdicts} value={verdict} onChange={setVerdict} />
              )}
              <textarea
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={4}
                maxLength={20_000}
                aria-label="Comment"
                placeholder={verdict === "approve" ? "Add a comment, if you like" : "What should they know?"}
                className={cn(agileTextarea, "mt-3 rounded-xl")}
              />
            </>
          )}
          {error && (
            <p role="alert" className="mt-3 text-13 leading-5 text-danger-secondary">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2 max-md:[&>button]:flex-1">
            <Button variant="secondary" size="xl" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" size="xl" loading={busy} disabled={shown === "review" && needsWords}>
              {shown === "merge" ? "Merge" : "Post on GitHub"}
            </Button>
          </div>
        </form>
      </ModalCore>
    </div>
  );
}
