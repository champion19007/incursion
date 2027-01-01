// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The small marks the board's cards and the pull request's page share.

import {
  CircleCheck,
  CircleDashed,
  CircleX,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
  MessageCircle,
} from "lucide-react";
import { cn } from "@incursion/utils";
import { BrandLogo } from "@/components/common/brand-logo";
import { HOSTS, type TCheck, type TReview, type TReviewer, type TReviewHost, type TStage } from "./reviews";

/** Reads JSON from this server, or throws the reason it refused. */
export const getJson = async <T,>(url: string): Promise<T> => {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`${response.status}`);
  return (await response.json()) as T;
};

export const VERDICTS: Record<TReviewer["state"], { label: string; icon: typeof CircleCheck; color: string }> = {
  pending: { label: "Waiting", icon: CircleDashed, color: "text-tertiary" },
  approved: { label: "Approved", icon: CircleCheck, color: "text-success-primary" },
  changes: { label: "Asked for changes", icon: CircleX, color: "text-danger-primary" },
  commented: { label: "Commented", icon: MessageCircle, color: "text-secondary" },
};

export const CHECKS: Record<TCheck["state"], { label: string; icon: typeof CircleCheck; color: string }> = {
  passed: { label: "Checks passed", icon: CircleCheck, color: "text-success-primary" },
  running: { label: "Checks running", icon: LoaderCircle, color: "text-tertiary" },
  failed: { label: "Checks failed", icon: CircleX, color: "text-danger-primary" },
};

const STAGE_ICONS: Record<TStage, [typeof GitMerge, string]> = {
  draft: [GitPullRequestDraft, "text-tertiary"],
  waiting: [GitPullRequest, "text-success-primary"],
  changes: [GitPullRequest, "text-success-primary"],
  approved: [GitPullRequest, "text-success-primary"],
  merged: [GitMerge, "text-[#8250df] dark:text-[#a78bfa]"],
  closed: [GitPullRequestClosed, "text-danger-primary"],
};

/** The pull request mark, in the colours people know from their code host. */
export function StageIcon({ stage, className }: { stage: TStage; className?: string }) {
  const [Icon, color] = STAGE_ICONS[stage];
  return <Icon className={cn("size-4 shrink-0", color, className)} aria-hidden />;
}

export function HostLogos({ host, className }: { host: TReviewHost; className?: string }) {
  return (
    <span className="flex shrink-0 -space-x-1.5">
      {HOSTS[host].logos.map((brand) => (
        <BrandLogo key={brand} brand={brand} className={className} />
      ))}
    </span>
  );
}

/** Lines added and removed, as numbers and as a bar in their proportion. Not every host sends them. */
export function DiffSize({ review, className }: { review: TReview; className?: string }) {
  const { additions, deletions } = review;
  if (additions === null || deletions === null) return null;
  return (
    <span className={cn("flex items-center gap-2.5 text-12 font-medium tabular-nums", className)}>
      <span className="flex h-1.5 w-12 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        <span className="min-w-1 bg-[#22c55e]" style={{ flex: additions }} />
        <span className="min-w-1 bg-[#ef4444]" style={{ flex: deletions }} />
      </span>
      <span className="text-success-primary">+{additions.toLocaleString()}</span>
      <span className="text-danger-primary">−{deletions.toLocaleString()}</span>
    </span>
  );
}
