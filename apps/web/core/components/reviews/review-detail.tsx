// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// One pull request: how far it has come, the work it belongs to, who reviews it and how its checks went.
// On GitHub it is read, reviewed and merged here too, once the reader has connected their account; on the
// other code hosts the files and the merge are one click away.

import { useState, type ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ArrowUpRight, ChevronLeft, CircleDashed, Link2, Plus } from "lucide-react";
import { StateGroupIcon } from "@incursion/propel/icons";
import { setToast, TOAST_TYPE } from "@incursion/propel/toast";
import type { ISearchIssueResponse, TStateGroups } from "@incursion/types";
import { Avatar, Loader } from "@incursion/ui";
import {
  calculateTimeAgoShort,
  cn,
  copyTextToClipboard,
  generateWorkItemLink,
  renderFormattedDate,
} from "@incursion/utils";
import { AiKeys, useAiProviders } from "@/components/agent/ai-keys";
import { PageTabs } from "@/components/agile/primitives";
import { BrandLogo } from "@/components/common/brand-logo";
import { ExistingIssuesListModal } from "@/components/core/modals/existing-issues-list-modal";
import { getButtonStyling } from "@incursion/propel/button";
import { IssueService } from "@/services/issue";
import { askGitHub, type TGitHubReview } from "./github";
import { ReviewActions } from "./review-actions";
import { ReviewAgent } from "./review-agent";
import { ReviewFiles } from "./review-files";
import { CHECKS, DiffSize, getJson, StageIcon, VERDICTS } from "./review-marks";
import { checksOf, HOSTS, hostName, reference, STAGES, stageOf, type TReview, type TReviewDetail } from "./reviews";

const issueService = new IssueService();
const CARD = "flex flex-col rounded-xl border border-subtle bg-layer-2 p-4";

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className={CARD}>
      <div className="mb-3 flex h-7 items-center justify-between gap-2">
        <h2 className="text-13 font-semibold text-primary">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

type TStep = { title: string; note: string; tone: "done" | "problem" | "now" | "ahead"; icon: ReactNode };

/** Opened, reviewed, checked, merged: where it stands and what holds it up. */
const stepsOf = (review: TReview): TStep[] => {
  const stage = stageOf(review);
  const isOver = review.status !== "open";
  const { reviewers, checks } = review;
  const approved = reviewers.filter((reviewer) => reviewer.state === "approved").length;
  const passed = checks.filter((check) => check.state === "passed").length;
  const check = checksOf(review);
  const isAnswered = approved > 0 && reviewers.every((reviewer) => reviewer.state !== "pending");
  const verdict = stage === "changes" ? "changes" : isAnswered ? "approved" : "pending";
  const mark = ({ icon: Icon, color }: { icon: typeof CircleDashed; color: string }) => (
    <Icon className={cn("size-5", color)} aria-hidden />
  );
  return [
    {
      title: "Opened",
      note: renderFormattedDate(new Date(review.opened_at * 1000)) ?? "",
      tone: "done",
      icon: mark(VERDICTS.approved),
    },
    {
      title: "Review",
      note:
        verdict === "changes"
          ? "Changes requested"
          : reviewers.length === 0
            ? "Nobody asked yet"
            : `${approved} of ${reviewers.length} approved`,
      tone: verdict === "changes" ? "problem" : verdict === "approved" ? "done" : isOver ? "ahead" : "now",
      icon: mark(VERDICTS[verdict]),
    },
    {
      title: "Checks",
      note: check ? `${passed} of ${checks.length} passed` : "None reported",
      tone: check === "passed" ? "done" : check === "failed" ? "problem" : check ? "now" : "ahead",
      icon: mark(check ? CHECKS[check] : VERDICTS.pending),
    },
    {
      title: review.status === "closed" ? "Closed" : "Merged",
      note:
        review.status === "merged" ? `Into ${review.base}` : review.status === "closed" ? "Without merging" : "Not yet",
      tone: review.status === "merged" ? "done" : review.status === "closed" ? "problem" : "ahead",
      icon: isOver ? <StageIcon stage={stage} className="size-5" /> : mark(VERDICTS.pending),
    },
  ];
};

const LINE: Record<TStep["tone"], string> = {
  done: "bg-[#22c55e]",
  problem: "bg-[#ef4444]",
  now: "bg-accent-primary",
  ahead: "bg-layer-3",
};

function Progress({ review }: { review: TReview }) {
  return (
    <ol className="mt-8 grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4" aria-label="Progress">
      {stepsOf(review).map(({ title, note, tone, icon }) => (
        <li key={title}>
          <span className={cn("mb-3 block h-1 rounded-full", LINE[tone])} aria-hidden />
          <span className="flex items-start gap-2">
            {icon}
            <span className="min-w-0">
              <span className="block text-13 font-semibold text-primary">{title}</span>
              <span className="mt-0.5 block text-12 text-secondary">{note}</span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function WorkItems({
  workspaceSlug,
  detail,
  onLinked,
}: {
  workspaceSlug: string;
  detail: TReviewDetail;
  onLinked: (items: TReviewDetail["work_items"]) => Promise<unknown>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const link = async (items: ISearchIssueResponse[]) => {
    try {
      await Promise.all(
        items.map((item) =>
          issueService.createIssueLink(workspaceSlug, item.project_id, item.id, {
            title: `PR #${detail.number} · ${detail.title}`.slice(0, 255),
            url: detail.url,
          })
        )
      );
    } catch {
      return void setToast({ type: TOAST_TYPE.ERROR, title: "Could not link the work item. Try again." });
    }
    // Shown at once: the server learns of the new links a moment later, through sync.
    await onLinked(
      items.map((item) => ({
        id: item.id,
        name: item.name,
        sequence_id: item.sequence_id,
        identifier: item.project__identifier,
        state: item.state__name,
        state_group: item.state__group,
      }))
    );
  };
  return (
    <Card
      title="Work items"
      action={
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="flex h-7 items-center gap-1 rounded-md px-2 text-12 font-medium text-secondary hover:bg-layer-transparent-hover hover:text-primary"
        >
          <Plus className="size-3.5" aria-hidden />
          Link
        </button>
      }
    >
      {detail.work_items.length === 0 ? (
        <p className="text-13 leading-5 text-tertiary">
          None yet. Link one here, or name it by its key in the title, description or branch.
        </p>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {detail.work_items.map((item) => (
            <li key={item.id}>
              <Link
                href={generateWorkItemLink({
                  workspaceSlug,
                  projectId: null,
                  issueId: item.id,
                  projectIdentifier: item.identifier,
                  sequenceId: item.sequence_id,
                })}
                className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-layer-transparent-hover"
              >
                {item.state_group && (
                  <StateGroupIcon stateGroup={item.state_group as TStateGroups} className="mt-0.5 shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="line-clamp-2 text-13 text-primary">{item.name}</span>
                  <span className="mt-0.5 block text-12 text-tertiary">
                    <span className="whitespace-nowrap">
                      {item.identifier}-{item.sequence_id}
                    </span>
                    {item.state && ` · ${item.state}`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ExistingIssuesListModal
        workspaceSlug={workspaceSlug}
        projectId={detail.project_id}
        isOpen={isOpen}
        handleClose={() => setIsOpen(false)}
        searchParams={{}}
        handleOnSubmit={link}
        shouldHideIssue={(issue) => detail.work_items.some((item) => item.id === issue.id)}
        workspaceLevelToggle
      />
    </Card>
  );
}

// Written by markdown-it on the server: raw HTML is escaped, script links and images left out.
const PROSE =
  "prose-sm prose-headings:text-primary prose-a:text-accent-primary prose-strong:text-primary prose-code:text-primary prose-pre:bg-layer-1 prose-pre:text-primary max-w-3xl text-14 leading-6 break-words text-primary prose";

const SAID: Record<string, string> = {
  approved: "approved it",
  changes_requested: "asked for changes",
  dismissed: "had a review dismissed",
};

function Activity({ activity }: { activity: TGitHubReview["activity"] }) {
  return (
    <section className="mt-10" aria-label="Activity">
      <h2 className="border-b border-subtle pb-2.5 text-13 font-semibold text-primary">Activity</h2>
      {activity.length === 0 && <p className="mt-5 text-13 text-tertiary">Nobody has said anything yet.</p>}
      <ul className="mt-5 space-y-5">
        {activity.map(({ id, by, avatar, state, at, html }) => (
          <li key={id} className="flex gap-3">
            <Avatar name={by} src={avatar || undefined} size="lg" showTooltip={false} />
            <div className="min-w-0 flex-1">
              <p className="text-13 leading-6 text-secondary">
                <span className="font-medium text-primary">{by}</span> {SAID[state] ?? "commented"}
                <span className="text-tertiary"> · {calculateTimeAgoShort(new Date(at))}</span>
              </p>
              {html && <div className={PROSE} dangerouslySetInnerHTML={{ __html: html }} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What stands in for the files until the reader's own GitHub account is connected. */
function ConnectGitHub() {
  return (
    <section aria-label="Connect GitHub" className="mt-6 max-w-2xl">
      <h2 className="text-16 font-semibold text-primary">Review it right here</h2>
      <p className="mt-1.5 mb-4 text-13 leading-5 text-secondary">
        Connect your GitHub account once to read the files, approve and merge without leaving this page. You can do here
        only what GitHub lets you do there.
      </p>
      <AiKeys only="github" />
    </section>
  );
}

export function ReviewDetail({
  workspaceSlug,
  review,
  onLinked,
  onChanged,
}: {
  workspaceSlug: string;
  review: TReview;
  onLinked: (keys: string[]) => Promise<unknown>;
  /** After a review or a merge here. */
  onChanged: () => unknown;
}) {
  const url = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/pull-requests/${review.id}`;
  // The board refreshes itself; a change there fetches the rest again.
  const {
    data: detail,
    error,
    mutate,
  } = useSWR(["review", url, review.changed_at], () => getJson<TReviewDetail>(url), { keepPreviousData: true });
  const isGitHub = review.provider === "github";
  const [tab, setTab] = useState<"overview" | "files">("overview");
  const { data: providers } = useAiProviders();
  const token = isGitHub ? providers?.find(({ id }) => id === "github")?.hint : undefined;
  const live = useSWR(
    token ? ["review-github", url, review.changed_at, token] : null,
    () => askGitHub<TGitHubReview>(`${url}/github`),
    // GitHub counts requests, so it is asked again when something changed, not each time the window is shown.
    { keepPreviousData: true, revalidateOnFocus: false }
  );
  const github = live.data;
  const stage = stageOf(review);
  const copyLink = async () => {
    await copyTextToClipboard(review.url);
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Link copied" });
  };

  return (
    <article className="flex h-full min-w-0 flex-col">
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-subtle px-4">
        <Link
          href={`/${workspaceSlug}/reviews/`}
          className="flex h-8 shrink-0 items-center gap-1 rounded-md pr-2 pl-1 text-13 font-medium text-secondary hover:bg-layer-transparent-hover hover:text-primary max-md:hidden"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Reviews
        </Link>
        <span className="h-4 w-px shrink-0 bg-layer-3 max-md:hidden" aria-hidden />
        <BrandLogo brand={HOSTS[review.provider].logos[0]!} className="size-6 rounded-md md:ml-1" />
        <span className="min-w-0 truncate text-13 text-secondary">{reference(review)}</span>
        <button
          type="button"
          onClick={() => void copyLink()}
          aria-label="Copy link"
          title="Copy link"
          className="grid size-7 shrink-0 place-items-center rounded-md text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
        >
          <Link2 className="size-4" />
        </button>
        <a
          href={review.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(getButtonStyling("primary", "xl"), "ml-auto shrink-0")}
        >
          <span className="max-w-48 truncate max-md:hidden">Open on {hostName(review)}</span>
          <span className="md:hidden">Open</span>
          <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-5 py-8 md:px-10">
          <p className="mb-3 flex items-center gap-2 text-13 font-medium text-secondary">
            <StageIcon stage={stage} />
            {STAGES[stage]}
          </p>
          <h1 className="max-w-3xl text-28 leading-9 font-semibold tracking-tight break-words text-primary">
            {review.title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 text-13 text-secondary">
            {review.author && (
              <span className="flex items-center gap-2">
                <Avatar name={review.author} src={review.author_avatar || undefined} size="md" showTooltip={false} />
                {review.author}
              </span>
            )}
            {review.head && review.base && (
              <span className="font-mono flex min-w-0 items-center gap-2 text-12">
                <span className="max-w-64 truncate rounded-md bg-layer-1 px-2 py-1" title={review.head}>
                  {review.head}
                </span>
                <span aria-label="into">→</span>
                <span className="max-w-48 truncate rounded-md bg-layer-1 px-2 py-1" title={review.base}>
                  {review.base}
                </span>
              </span>
            )}
          </div>

          {isGitHub && (
            <div className="mt-6 -mb-2">
              <PageTabs
                label="Pull request"
                tabs={[
                  { key: "overview", label: "Overview" },
                  { key: "files", label: "Files", count: review.files ?? github?.file_count },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
          )}

          {tab === "files" ? (
            <div>
              {github ? (
                <ReviewFiles reviewId={review.id} url={review.url} github={github} />
              ) : live.error ? (
                <p role="alert" className="mt-6 text-13 leading-5 text-secondary">
                  {(live.error as Error).message}{" "}
                  <button type="button" onClick={() => void live.mutate()} className="underline underline-offset-2">
                    Try again
                  </button>
                </p>
              ) : providers && !token ? (
                <ConnectGitHub />
              ) : (
                <Loader className="mt-6 space-y-3">
                  {[0, 1, 2].map((file) => (
                    <Loader.Item key={file} height="120px" width="100%" />
                  ))}
                </Loader>
              )}
            </div>
          ) : (
            <div>
              <Progress review={review} />

              {error && !detail ? (
                <p role="alert" className="mt-10 text-13 text-secondary">
                  The rest could not be loaded. Check your connection, or open the pull request on {hostName(review)}.
                </p>
              ) : !detail ? (
                <Loader className="mt-10 grid gap-4 md:grid-cols-3">
                  {[0, 1, 2].map((card) => (
                    <Loader.Item key={card} height="140px" width="100%" />
                  ))}
                </Loader>
              ) : (
                <>
                  <div className="mt-10 grid gap-4 md:grid-cols-3">
                    <WorkItems
                      workspaceSlug={workspaceSlug}
                      detail={detail}
                      onLinked={async (items) => {
                        const workItems = [...detail.work_items, ...items];
                        await mutate({ ...detail, work_items: workItems }, { revalidate: false });
                        // The board's card names them too.
                        await onLinked(workItems.map((item) => `${item.identifier}-${item.sequence_id}`));
                      }}
                    />
                    <Card title="Reviewers">
                      {review.reviewers.length === 0 ? (
                        <p className="text-13 leading-5 text-tertiary">
                          Nobody asked yet. Ask someone on {hostName(review)}, and they show up here.
                        </p>
                      ) : (
                        <ul className="space-y-3">
                          {review.reviewers.map(({ name, avatar, state }) => {
                            const { label, icon: Icon, color } = VERDICTS[state];
                            return (
                              <li key={name} className="flex items-center gap-2.5">
                                <Avatar name={name} src={avatar || undefined} size="lg" showTooltip={false} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-13 text-primary" title={name}>
                                    {name}
                                  </span>
                                  <span className="block text-12 text-tertiary">{label}</span>
                                </span>
                                <Icon className={cn("size-4 shrink-0", color)} aria-hidden />
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </Card>
                    <Card title="Changes">
                      <DiffSize review={review} />
                      {review.files !== null && (
                        <p className="mt-2 text-13 text-secondary">
                          {review.files.toLocaleString()} {review.files === 1 ? "file" : "files"} changed
                        </p>
                      )}
                      {review.checks.length > 0 && (
                        <ul className="mt-4 space-y-2 border-t border-subtle pt-3.5">
                          {review.checks.map(({ name, state }, index) => {
                            const { label, icon: Icon, color } = CHECKS[state];
                            return (
                              // oxlint-disable-next-line react/no-array-index-key -- GitHub's workflows all share one name
                              <li key={`${name}:${index}`} className="flex items-center gap-2 text-13 text-primary">
                                <Icon className={cn("size-4 shrink-0", color)} aria-label={label} />
                                <span className="truncate" title={name}>
                                  {name}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {isGitHub ? (
                        <button
                          type="button"
                          onClick={() => setTab("files")}
                          className={cn(getButtonStyling("secondary", "xl"), "mt-4 w-fit")}
                        >
                          See the files
                        </button>
                      ) : (
                        <a
                          href={review.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={cn(
                            getButtonStyling("secondary", "xl"),
                            "mt-4 w-fit",
                            review.files === null && review.checks.length === 0 && "mt-0"
                          )}
                        >
                          {review.status === "open" ? "Files and merge" : "See the files"}
                          <ArrowUpRight className="size-3.5" aria-hidden />
                        </a>
                      )}
                    </Card>
                  </div>

                  {review.provider === "github" && <ReviewAgent workspaceSlug={workspaceSlug} review={review} />}

                  <section className="mt-10" aria-label="Description">
                    <h2 className="border-b border-subtle pb-2.5 text-13 font-semibold text-primary">Description</h2>
                    {detail.description_html ? (
                      <div
                        className={cn(PROSE, "mt-5")}
                        dangerouslySetInnerHTML={{ __html: detail.description_html }}
                      />
                    ) : (
                      <p className="mt-5 text-13 text-tertiary">No description.</p>
                    )}
                  </section>
                  {github && <Activity activity={github.activity} />}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {github && (
        <ReviewActions
          address={url}
          review={review}
          github={github}
          onDone={() => {
            void live.mutate();
            onChanged();
          }}
        />
      )}
      {isGitHub && review.status === "open" && providers && !token && tab === "overview" && (
        <div className="relative z-[2] flex shrink-0 items-center gap-3 border-t border-subtle bg-surface-1 px-4 py-3">
          <p className="min-w-0 flex-1 text-13 leading-5 text-secondary">Review and merge it from here.</p>
          <button type="button" onClick={() => setTab("files")} className={cn(getButtonStyling("primary", "xl"))}>
            Connect GitHub
          </button>
        </div>
      )}
    </article>
  );
}
