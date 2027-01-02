// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reviews: the pull requests of every connected repository on one board, from waiting for review to
// done, each with what it needs from the reader. The data comes from the repositories' webhooks.

import { useState } from "react";
import Link from "next/link";
import useSWR, { useSWRConfig } from "swr";
import { UserRound } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { setToast, TOAST_TYPE } from "@incursion/propel/toast";
import { Avatar, Loader } from "@incursion/ui";
import { calculateTimeAgoShort, cn } from "@incursion/utils";
import { BrandLogo } from "@/components/common/brand-logo";
import { AgileHeading, EmptyState, LoadFailed, PageTabs, agileButton, agileInput } from "@/components/agile/primitives";
import { ToolbarSelect, toolbarButton } from "@/components/common/labelled-control";
import { ConnectDialog } from "@/components/integrations/connect-dialog";
import { ConnectFirst } from "./connect-first";
import { ReviewDetail } from "./review-detail";
import { CHECKS, DiffSize, getJson, HostLogos, StageIcon, VERDICTS } from "./review-marks";
import {
  checksOf,
  HOSTS,
  inScope,
  lanesOf,
  reference,
  stageOf,
  turnOf,
  type TLane,
  type TListedReview,
  type TReviewHost,
  type TScope,
  type TUsernames,
} from "./reviews";

type TReviews = { pull_requests: TListedReview[]; usernames: TUsernames; connected: TReviewHost[] };

const SCOPES: { key: TScope; label: string }[] = [
  { key: "all", label: "Everyone" },
  { key: "turn", label: "Your turn" },
  { key: "mine", label: "Opened by you" },
];
/** Cards a lane shows before "Show more". */
const LANE_START = 12;

/** Asks for the reader's own name on each connected host, which is what tells their pull requests apart. */
function UsernameForm({
  hosts,
  usernames,
  onSave,
}: {
  hosts: TReviewHost[];
  usernames: TUsernames;
  onSave: (names: TUsernames) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3 rounded-xl border border-subtle bg-layer-2 p-3.5"
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        await onSave(Object.fromEntries(hosts.map((host) => [host, String(data.get(host) ?? "").trim()])));
        setBusy(false);
      }}
    >
      <div>
        <p className="text-13 font-medium text-primary">Which pull requests are yours?</p>
        <p className="mt-0.5 text-12 leading-5 text-secondary">
          Add your username. Only you use it, to sort this page.
        </p>
      </div>
      {hosts.map((host) => (
        <label key={host} className="flex items-center gap-2">
          <HostLogos host={host} className="size-8" />
          <input
            name={host}
            defaultValue={usernames[host]}
            maxLength={100}
            autoComplete="off"
            aria-label={`Your ${HOSTS[host].name} username`}
            placeholder={`${HOSTS[host].name} username`}
            className={agileInput}
          />
        </label>
      ))}
      <Button type="submit" variant="secondary" size="xl" loading={busy}>
        Save
      </Button>
    </form>
  );
}

function ReviewCard({
  review,
  turn,
  workspaceSlug,
}: {
  review: TListedReview;
  turn: string | undefined;
  workspaceSlug: string;
}) {
  const check = review.status === "open" ? checksOf(review) : undefined;
  const Check = check && CHECKS[check];
  const isOver = review.status !== "open";
  return (
    <Link
      href={`/${workspaceSlug}/reviews/${review.id}/`}
      className="block rounded-xl border border-subtle bg-surface-1 p-4 shadow-raised-100 transition-colors hover:border-strong dark:bg-layer-2"
    >
      <span className="flex items-center gap-2 text-12 text-tertiary">
        <BrandLogo brand={HOSTS[review.provider].logos[0]!} className="size-5 rounded" />
        {/* A long repository name is cut before the number, which people look for. */}
        <span className="flex min-w-0 flex-1 gap-1" title={reference(review)}>
          <span className="truncate">{review.repository}</span>
          <span className="shrink-0">{reference(review).slice(review.repository.length).trim()}</span>
        </span>
        <span className="shrink-0 tabular-nums">{calculateTimeAgoShort(new Date(review.changed_at * 1000))}</span>
      </span>
      <span className="mt-2.5 flex gap-2">
        {isOver && <StageIcon stage={stageOf(review)} className="mt-0.5" />}
        <span className="line-clamp-2 text-14 leading-5 font-medium break-words text-primary">{review.title}</span>
      </span>
      {review.work_item_keys.length > 0 && (
        <span className="mt-2.5 flex flex-wrap gap-1.5">
          {review.work_item_keys.map((key) => (
            <span key={key} className="rounded-md bg-layer-1 px-1.5 py-0.5 text-11 font-medium text-secondary">
              {key}
            </span>
          ))}
        </span>
      )}
      {!isOver && (
        <>
          <DiffSize review={review} className="mt-3.5" />
          {(review.reviewers.length > 0 || Check) && (
            <span className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              {review.reviewers.slice(0, 4).map(({ name, avatar, state }) => {
                const { label, icon: Icon, color } = VERDICTS[state];
                return (
                  <span key={name} className="relative" title={`${name}: ${label}`}>
                    <Avatar name={name} src={avatar || undefined} size="base" showTooltip={false} />
                    <Icon
                      className={cn("absolute -right-1.5 -bottom-1 size-3.5 rounded-full bg-surface-1", color)}
                      strokeWidth={2.5}
                      aria-label={`${name}: ${label}`}
                    />
                  </span>
                );
              })}
              {review.reviewers.length > 4 && (
                <span className="text-12 text-tertiary">+{review.reviewers.length - 4}</span>
              )}
              {Check && (
                <span className={cn("ml-auto flex items-center gap-1 text-12", Check.color)}>
                  <Check.icon className="size-3.5" aria-hidden />
                  {Check.label}
                </span>
              )}
            </span>
          )}
        </>
      )}
      {turn && (
        <span className="mt-3.5 flex items-center gap-2 border-t border-subtle pt-3 text-12 font-semibold text-primary">
          <span className="size-1.5 rounded-full bg-ember" aria-hidden />
          Your turn: {turn.toLowerCase()}
        </span>
      )}
    </Link>
  );
}

function Lane({ lane, usernames, workspaceSlug }: { lane: TLane; usernames: TUsernames; workspaceSlug: string }) {
  const [isLong, setIsLong] = useState(false);
  const shown = isLong ? lane.reviews : lane.reviews.slice(0, LANE_START);
  return (
    <section
      aria-label={lane.title}
      className="flex min-h-0 min-w-0 flex-col rounded-2xl bg-layer-1 md:min-w-[212px] md:flex-1"
    >
      <h2 className="flex shrink-0 items-center gap-2 px-4 pt-3.5 pb-2.5 text-13 font-semibold text-primary">
        {lane.title}
        <span className="font-normal text-tertiary tabular-nums">{lane.reviews.length}</span>
      </h2>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-2.5 pb-2.5">
        {shown.map((review) => (
          <ReviewCard key={review.id} review={review} turn={turnOf(review, usernames)} workspaceSlug={workspaceSlug} />
        ))}
        {lane.reviews.length === 0 && <p className="px-1.5 pb-2 text-12 text-tertiary">None</p>}
        {lane.reviews.length > shown.length && (
          <button
            type="button"
            onClick={() => setIsLong(true)}
            className="w-full rounded-lg py-2 text-12 font-medium text-secondary hover:bg-layer-transparent-hover hover:text-primary"
          >
            Show {lane.reviews.length - shown.length} more
          </button>
        )}
      </div>
    </section>
  );
}

const EMPTY: Record<TScope, { title: string; text: string }> = {
  all: {
    title: "No pull requests yet",
    text: "Each one shows up the next time something happens on it: opened, updated, reviewed or merged.",
  },
  turn: {
    title: "Nothing needs you right now",
    text: "A pull request that waits for your review or your fix shows here.",
  },
  mine: {
    title: "You have no pull requests here yet",
    text: "The next one you open in a connected repository shows here.",
  },
};

const PANEL = "flex h-full w-full flex-col overflow-hidden bg-surface-1";

type TPage = { workspaceSlug: string; reviewId: string | undefined };

function Reviews({ workspaceSlug, reviewId, onConnect }: TPage & { onConnect: (host: TReviewHost) => void }) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}`;
  const { data, error, mutate } = useSWR(["reviews", workspaceSlug], () => getJson<TReviews>(`${base}/pull-requests`), {
    refreshInterval: 60_000,
  });
  const [scope, setScope] = useState<TScope>("all");
  const [repository, setRepository] = useState("");
  const [isEditing, setIsEditing] = useState(false);

  if (error && !data)
    return (
      <div className={cn(PANEL, "items-center justify-center p-6 text-center")}>
        <LoadFailed message="Reviews could not be loaded." onRetry={() => void mutate()} />
      </div>
    );
  if (data?.connected.length === 0)
    return (
      <div className={PANEL}>
        <ConnectFirst onConnect={onConnect} />
      </div>
    );

  const opened = reviewId ? data?.pull_requests.find((review) => review.id === reviewId) : undefined;
  if (opened)
    return (
      <div className={PANEL}>
        <ReviewDetail
          key={opened.id}
          workspaceSlug={workspaceSlug}
          review={opened}
          // GitHub tells us what changed through the repository's webhook, a moment later.
          onChanged={() => setTimeout(() => void mutate(), 3000)}
          onLinked={(keys) =>
            mutate(
              (list) =>
                list && {
                  ...list,
                  pull_requests: list.pull_requests.map((one) =>
                    one.id === opened.id ? { ...one, work_item_keys: keys } : one
                  ),
                },
              { revalidate: false }
            )
          }
        />
      </div>
    );
  if (reviewId && data)
    return (
      <div className={cn(PANEL, "items-center justify-center p-6 text-center")}>
        <p className="text-14 text-secondary">This pull request is no longer here.</p>
        <Link href={`/${workspaceSlug}/reviews/`} className={cn(agileButton, "mt-4")}>
          All reviews
        </Link>
      </div>
    );

  const usernames = data?.usernames ?? {};
  const hosts = data?.connected ?? [];
  const names = [...new Set(hosts.flatMap((host) => (usernames[host] ? [`@${usernames[host]}`] : [])))];
  // oxlint-disable-next-line unicorn/no-array-sort -- a fresh array; toSorted is newer than our build target
  const repositories = [...new Set(data?.pull_requests.map((review) => review.repository) ?? [])].sort();
  const reviews = data?.pull_requests.filter((review) => !repository || review.repository === repository) ?? [];
  const shown = inScope(reviews, scope, usernames);
  // Without a username nothing can be told to be theirs.
  const asksName = isEditing || (names.length === 0 && scope !== "all");

  const saveNames = async (entered: TUsernames) => {
    const changed = Object.entries(entered).filter(([host, name]) => name !== (usernames[host as TReviewHost] ?? ""));
    const responses = await Promise.all(
      changed.map(([provider, username]) =>
        fetch(`${base}/code-username`, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, username }),
        }).catch(() => undefined)
      )
    );
    if (responses.some((response) => !response?.ok))
      return void setToast({ type: TOAST_TYPE.ERROR, title: "Could not save your username. Try again." });
    await mutate();
    setIsEditing(false);
  };

  return (
    <div className={PANEL}>
      <div className="shrink-0 px-page-x pt-4">
        <AgileHeading title="Reviews" description="Every pull request, and what each one is waiting for.">
          {data && repositories.length > 1 && (
            <ToolbarSelect
              label="Repository"
              value={repository}
              options={[{ value: "", label: "All" }, ...repositories.map((name) => ({ value: name, label: name }))]}
              onChange={setRepository}
            />
          )}
          {data && (
            <button
              type="button"
              aria-expanded={asksName}
              onClick={() => setIsEditing(!isEditing)}
              className={cn(toolbarButton(), "max-w-52 min-w-0")}
            >
              <UserRound className="size-3.5 shrink-0 text-tertiary" aria-hidden />
              <span className="truncate">{names.join(", ") || "Add your username"}</span>
            </button>
          )}
        </AgileHeading>
        <PageTabs
          label="Show"
          tabs={SCOPES.map(({ key, label }) => ({
            key,
            label,
            count: key === "turn" ? inScope(reviews, key, usernames).length : undefined,
          }))}
          value={scope}
          onChange={setScope}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-page-x pb-6 max-md:pb-8">
        {asksName && (
          <div className="mb-5 w-full max-w-md shrink-0">
            <UsernameForm hosts={hosts} usernames={usernames} onSave={saveNames} />
          </div>
        )}
        {!data ? (
          <Loader className="grid gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((lane) => (
              <Loader.Item key={lane} height="320px" width="100%" />
            ))}
          </Loader>
        ) : shown.length > 0 ? (
          <div className="flex min-h-0 flex-1 gap-3 max-md:flex-none max-md:flex-col md:overflow-x-auto">
            {lanesOf(shown).map((lane) => (
              <Lane key={lane.title} lane={lane} usernames={usernames} workspaceSlug={workspaceSlug} />
            ))}
          </div>
        ) : (
          !(asksName && names.length === 0) && <EmptyState title={EMPTY[scope].title}>{EMPTY[scope].text}</EmptyState>
        )}
      </div>
    </div>
  );
}

export function ReviewsPage(props: TPage) {
  const { mutate } = useSWRConfig();
  const [host, setHost] = useState<TReviewHost>();
  return (
    <>
      <Reviews {...props} onConnect={setHost} />
      {/* Beside the page, not in it: the page changes as soon as a repository is connected, while the
          dialog may still be showing the address and secret to paste. */}
      {host && (
        <ConnectDialog
          workspaceSlug={props.workspaceSlug}
          name={HOSTS[host].name}
          setup={host}
          onClose={() => {
            setHost(undefined);
            void mutate(["reviews", props.workspaceSlug]);
          }}
        />
      )}
    </>
  );
}
