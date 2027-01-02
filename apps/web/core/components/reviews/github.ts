// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A pull request as GitHub shows it to the reader, with their own token (apps/edge/src/agent/pull-request.ts).

export type TFile = {
  path: string;
  previous_path: string | null;
  status: string;
  additions: number;
  deletions: number;
  version: string;
  patch: string | null;
};
export type TMethod = "squash" | "merge" | "rebase";
export type TVerdict = "approve" | "changes" | "comment";
export type TGitHubReview = {
  commit: string;
  status: "open" | "closed" | "merged";
  draft: boolean;
  is_mine: boolean;
  files: TFile[];
  file_count: number;
  merge: { state: string; allowed: boolean; methods: TMethod[] };
  activity: { id: string; by: string; avatar: string; state: string; at: string; html: string }[];
};

/** Asks this server, and throws what it says went wrong. With a body it sends one. */
export const askGitHub = async <T = void>(url: string, body?: object): Promise<T> => {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...(body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => undefined);
  if (response?.status === 204) return undefined as T;
  const answer = await response?.json().catch(() => undefined);
  if (response?.ok && answer) return answer as T;
  throw new Error(answer?.message ?? "Could not reach the server. Check your connection, then try again.");
};

/** Whether it can be merged now, and what to say about it. */
export const mergeStanding = ({ merge, draft }: TGitHubReview, base: string): { ready: boolean; note: string } => {
  if (draft) return { ready: false, note: "Still a draft" };
  const ready = ["clean", "unstable", "has_hooks"].includes(merge.state);
  const notes: Record<string, string> = {
    unstable: "Can be merged, but a check has not passed",
    behind: `Behind ${base}: update the branch first`,
    dirty: `Conflicts with ${base}`,
    blocked: "Waiting for a review or a check the repository requires",
    unknown: "GitHub is still checking whether it can be merged",
  };
  if (ready && !merge.allowed) return { ready: false, note: "Merging needs write access to the repository" };
  return { ready, note: notes[merge.state] ?? "Ready to merge" };
};
