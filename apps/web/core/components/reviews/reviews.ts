// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// What the Reviews page shows, as the server sends it (apps/edge/src/workspace/reviews.ts), and how it is grouped.

import { CODE_HOST_NAMES } from "@incursion/edge-sync";
import type { TBrand } from "@/components/common/brand-logo";

export type TReviewHost = "github" | "gitlab" | "bitbucket" | "gogs";
export type TReviewer = { name: string; avatar: string; state: "pending" | "approved" | "changes" | "commented" };
export type TCheck = { name: string; state: "running" | "passed" | "failed" };
export type TReview = {
  id: string;
  project_id: string;
  provider: TReviewHost;
  repository: string;
  number: string;
  title: string;
  url: string;
  status: "open" | "merged" | "closed";
  draft: boolean;
  author: string;
  author_avatar: string;
  head: string;
  base: string;
  additions: number | null;
  deletions: number | null;
  files: number | null;
  reviewers: TReviewer[];
  /** Of the latest commit. */
  checks: TCheck[];
  opened_at: number;
  changed_at: number;
};
/** The list also names each one's work items, such as "WEB-12". */
export type TListedReview = TReview & { work_item_keys: string[] };
export type TReviewDetail = TReview & {
  description_html: string;
  work_items: {
    id: string;
    name: string;
    sequence_id: number;
    identifier: string;
    state: string | null;
    state_group: string | null;
  }[];
};
export type TUsernames = Partial<Record<TReviewHost, string>>;

/** `gogs` connections are Gitea's too: both send the same webhooks. */
export const HOSTS: Record<TReviewHost, { name: string; logos: TBrand[] }> = {
  github: { name: CODE_HOST_NAMES.github, logos: ["github"] },
  gitlab: { name: CODE_HOST_NAMES.gitlab, logos: ["gitlab"] },
  bitbucket: { name: CODE_HOST_NAMES.bitbucket, logos: ["bitbucket"] },
  gogs: { name: CODE_HOST_NAMES.gogs, logos: ["gitea", "gogs"] },
};

/** "acme/shop #7", or GitLab's own "acme/api !3". */
export const reference = ({ provider, repository, number }: TReview) =>
  `${repository} ${provider === "gitlab" ? "!" : "#"}${number}`;

/** Where the pull request opens: a self-hosted server by its address, the others by name. */
export const hostName = ({ provider, url }: TReview) =>
  provider === "gogs" ? new URL(url).hostname : HOSTS[provider].name;

const isMe = (name: string, { provider }: TReview, usernames: TUsernames) =>
  !!usernames[provider] && usernames[provider].toLowerCase() === name.toLowerCase();

export type TStage = "draft" | "waiting" | "changes" | "approved" | "merged" | "closed";
export const STAGES: Record<TStage, string> = {
  draft: "Draft",
  waiting: "Waiting for review",
  changes: "Changes requested",
  approved: "Approved",
  merged: "Merged",
  closed: "Closed",
};

export const stageOf = ({ status, draft, reviewers }: TReview): TStage => {
  if (status !== "open") return status;
  if (draft) return "draft";
  if (reviewers.some((reviewer) => reviewer.state === "changes")) return "changes";
  // One approval is not enough while someone else who was asked has yet to answer.
  if (reviewers.some((reviewer) => reviewer.state === "pending")) return "waiting";
  return reviewers.some((reviewer) => reviewer.state === "approved") ? "approved" : "waiting";
};

/** The checks as one result: any failure wins, then anything still running; undefined when none reported. */
export const checksOf = ({ checks }: TReview): TCheck["state"] | undefined =>
  (["failed", "running", "passed"] as const).find((state) => checks.some((check) => check.state === state));

const byMe = (review: TReview, usernames: TUsernames) => isMe(review.author, review, usernames);

/** What this pull request needs from the reader now, if anything. */
export const turnOf = (review: TReview, usernames: TUsernames): string | undefined => {
  if (review.status !== "open") return undefined;
  if (review.reviewers.some(({ name, state }) => state === "pending" && isMe(name, review, usernames)))
    return "Review it";
  if (review.draft || !byMe(review, usernames)) return undefined;
  if (stageOf(review) === "changes") return "Make the changes";
  if (checksOf(review) === "failed") return "Fix the checks";
  return stageOf(review) === "approved" && checksOf(review) !== "running" ? "Merge it" : undefined;
};

export type TScope = "all" | "turn" | "mine";
export const inScope = (reviews: TListedReview[], scope: TScope, usernames: TUsernames) =>
  scope === "all"
    ? reviews
    : reviews.filter((review) => (scope === "turn" ? turnOf(review, usernames) : byMe(review, usernames)));

export type TLane = { title: string; reviews: TListedReview[] };

/** The board's lanes, left to right the way a pull request travels. Drafts take one only when there are some. */
export const lanesOf = (reviews: TListedReview[]): TLane[] => {
  const lane = (title: string, ...stages: TStage[]) => ({
    title,
    reviews: reviews.filter((review) => stages.includes(stageOf(review))),
  });
  const drafts = lane("Drafts", "draft");
  return [
    ...(drafts.reviews.length > 0 ? [drafts] : []),
    lane(STAGES.waiting, "waiting"),
    lane(STAGES.changes, "changes"),
    lane(STAGES.approved, "approved"),
    lane("Done", "merged", "closed"),
  ];
};
