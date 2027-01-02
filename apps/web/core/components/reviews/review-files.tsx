// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The Files tab of a GitHub pull request: each file's changes, with a tick for the ones already read.

import { useId, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Checkbox } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { parsePatch, type TDiffRow } from "./diff";
import type { TFile, TGitHubReview } from "./github";

/** Files start open until this many lines are on the page, so a large change still opens at once. */
const OPEN_LINES = 1200;

const storageKey = (reviewId: string) => `incursion:read-files:${reviewId}`;
/** A file read in this browser, until it changes again. */
const markOf = ({ path, version }: TFile) => `${version}:${path}`;

const readMarks = (reviewId: string): string[] => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(storageKey(reviewId)) ?? "[]") as string[];
  } catch {
    return [];
  }
};

const ROW: Record<TDiffRow["kind"], { line: string; sign: string }> = {
  same: { line: "", sign: " " },
  added: { line: "bg-[#22c55e]/15", sign: "+" },
  removed: { line: "bg-[#ef4444]/15", sign: "−" },
  gap: { line: "bg-layer-1", sign: "" },
};
const NUMBER = "w-11 shrink-0 px-2 text-right text-tertiary select-none tabular-nums";

function Changes({ rows, path }: { rows: TDiffRow[]; path: string }) {
  return (
    <section aria-label={`Changes in ${path}`} className="border-t border-subtle font-code text-12 leading-5">
      {rows.map((row, index) =>
        row.kind === "gap" ? (
          // oxlint-disable-next-line react/no-array-index-key -- a patch never changes its order
          <p key={index} className={cn(ROW.gap.line, "px-4 py-1.5 font-body text-tertiary")}>
            {row.text}
          </p>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key -- as above
          <div key={index} className={cn("flex", ROW[row.kind].line)}>
            <span className={cn(NUMBER, "max-md:hidden")}>{row.before}</span>
            <span className={NUMBER}>{row.after ?? <span className="md:hidden">{row.before}</span>}</span>
            <span className="w-4 shrink-0 text-tertiary select-none">{ROW[row.kind].sign}</span>
            <span className="min-w-0 flex-1 pr-3 wrap-anywhere whitespace-pre-wrap text-primary select-text">
              {row.text}
            </span>
          </div>
        )
      )}
    </section>
  );
}

function FileChanges({
  file,
  rows,
  isRead,
  startsOpen,
  onRead,
}: {
  file: TFile;
  rows: TDiffRow[] | null;
  isRead: boolean;
  startsOpen: boolean;
  onRead: (isRead: boolean) => void;
}) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(startsOpen && !isRead);
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <li className="overflow-clip rounded-xl border border-subtle bg-surface-1">
      <div className="sticky top-0 z-[1] flex items-center gap-2 bg-layer-2 pr-3">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left"
        >
          <ChevronRight
            className={cn("size-4 shrink-0 text-tertiary transition-transform", isOpen && "rotate-90")}
            aria-hidden
          />
          <span className="min-w-0">
            <span className={cn("block truncate text-13 font-medium", isRead ? "text-tertiary" : "text-primary")}>
              {file.path.slice(cut)}
            </span>
            {(cut > 0 || file.previous_path) && (
              <span className="block truncate text-12 text-tertiary" title={file.path}>
                {file.previous_path ? `was ${file.previous_path}` : file.path.slice(0, cut - 1)}
              </span>
            )}
          </span>
        </button>
        <span className="flex shrink-0 gap-1.5 text-12 font-medium tabular-nums">
          {file.additions > 0 && <span className="text-success-primary">+{file.additions.toLocaleString()}</span>}
          {file.deletions > 0 && <span className="text-danger-primary">−{file.deletions.toLocaleString()}</span>}
        </span>
        <label
          htmlFor={id}
          className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 pl-2 text-12 text-secondary"
        >
          <Checkbox
            id={id}
            checked={isRead}
            aria-label={`${file.path} read`}
            onChange={(event) => {
              onRead(event.target.checked);
              setIsOpen(!event.target.checked);
            }}
          />
          Read
        </label>
      </div>
      {isOpen &&
        (rows && rows.length > 0 ? (
          <Changes rows={rows} path={file.path} />
        ) : (
          <p className="border-t border-subtle px-4 py-3 text-13 text-tertiary">
            {file.status === "renamed"
              ? "Renamed, with no other change."
              : "A picture, another file without text, or a change too large to show here."}
          </p>
        ))}
    </li>
  );
}

export function ReviewFiles({ reviewId, url, github }: { reviewId: string; url: string; github: TGitHubReview }) {
  const [marks, setMarks] = useState(() => readMarks(reviewId));
  const files = useMemo(() => {
    let lines = 0;
    return github.files.map((file) => {
      const rows = file.patch === null ? null : parsePatch(file.patch);
      const startsOpen = lines < OPEN_LINES && (rows?.length ?? 0) < OPEN_LINES;
      lines += startsOpen ? (rows?.length ?? 0) : 0;
      return { file, rows, startsOpen };
    });
  }, [github.files]);
  const readCount = files.filter(({ file }) => marks.includes(markOf(file))).length;

  const mark = (file: TFile, isRead: boolean) => {
    // Only marks of files as they are now, so the list cannot grow for ever.
    const current = new Set(github.files.map(markOf));
    const next = marks.filter((one) => current.has(one) && one !== markOf(file));
    if (isRead) next.push(markOf(file));
    setMarks(next);
    try {
      globalThis.localStorage?.setItem(storageKey(reviewId), JSON.stringify(next));
    } catch {
      // Storage blocked: remembered for this visit only.
    }
  };

  if (files.length === 0) return <p className="mt-6 text-13 text-tertiary">No files changed.</p>;
  return (
    <section aria-label="Files" className="mt-6">
      <div className="mb-3 flex items-center gap-3 text-13 text-secondary">
        <p className="shrink-0 tabular-nums">
          {readCount} of {files.length} read
        </p>
        <span className="h-1 max-w-40 flex-1 overflow-hidden rounded-full bg-layer-3" aria-hidden>
          <span
            className="block h-full rounded-full bg-accent-primary transition-[width] duration-300"
            style={{ width: `${(readCount / files.length) * 100}%` }}
          />
        </span>
      </div>
      <ul className="space-y-3">
        {files.map(({ file, rows, startsOpen }) => (
          <FileChanges
            key={file.path}
            file={file}
            rows={rows}
            startsOpen={startsOpen}
            isRead={marks.includes(markOf(file))}
            onRead={(isRead) => mark(file, isRead)}
          />
        ))}
      </ul>
      {github.file_count > files.length && (
        <p className="mt-4 text-13 text-secondary">
          The first {files.length} of {github.file_count.toLocaleString()} files.{" "}
          <a href={`${url}/files`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            See the rest on GitHub
          </a>
        </p>
      )}
    </section>
  );
}
