// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reviews: the pull requests of every connected repository on one board, from waiting for review to
// done, each with what it needs from the reader. The data comes from the repositories' webhooks.

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { UserRound } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { setToast, TOAST_TYPE } from "@plane/propel/toast";
import { Avatar, Loader } from "@plane/ui";
import { calculateTimeAgoShort, cn } from "@plane/utils";
import { BrandLogo } from "@/components/common/brand-logo";
import { planningButton, planningInput } from "@/components/planning/styles";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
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

/** No repository is connected in any project this person can see. */
const ConnectFirst = observer(function ConnectFirst({ workspaceSlug }: { workspaceSlug: string }) {
  const { joinedProjectIds, getProjectById } = useProject();
  const { allowPermissions } = useUserPermissions();
  const projects = (joinedProjectIds ?? []).flatMap((id) => {
    const project = getProjectById(id);
    const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT, workspaceSlug, id);
    return project && isAdmin ? [project] : [];
  });
  return (
    <div className="grid h-full place-items-center overflow-y-auto p-6">
      <div className="max-w-md text-center">
        <div className="mb-5 flex justify-center gap-2">
          {(Object.keys(HOSTS) as TReviewHost[]).flatMap((host) =>
            HOSTS[host].logos.map((brand) => <BrandLogo key={brand} brand={brand} />)
          )}
        </div>
        <h1 className="text-20 font-semibold text-primary">See pull requests next to the work</h1>
        <p className="mt-2 text-14 leading-6 text-secondary">
          Connect a repository, and its pull requests show up here with their reviewers and the work items they belong
          to.
        </p>
        {projects.length > 0 ? (
          <>
            <p className="mt-6 mb-2 text-12 text-tertiary">Connect a repository to</p>
            <div className="flex flex-wrap justify-center gap-2">
              {projects.map((project) => (
                <Link
                  key={project.id}
                  // Connections are part of Agile planning, which a project may still have to switch on.
                  href={
                    project.agile_view
                      ? `/${workspaceSlug}/projects/${project.id}/agile?view=settings`
                      : `/${workspaceSlug}/settings/projects/${project.id}/features`
                  }
                  className={cn(planningButton, "max-w-60 truncate")}
                >
                  {project.name}
                </Link>
              ))}
            </div>
            {projects.some((project) => !project.agile_view) && (
              <p className="mt-4 text-12 leading-5 text-tertiary">
                Connections are in Agile planning. Where it is off, switch it on first in the project&apos;s features.
              </p>
            )}
          </>
        ) : (
          <p className="mt-4 text-13 text-tertiary">Ask an admin of one of your projects to connect one.</p>
        )}
      </div>
    </div>
  );
});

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
            className={planningInput}
          />
        </label>
      ))}
      <button type="submit" disabled={busy} className={planningButton}>
        {busy ? "Saving…" : "Save"}
      </button>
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

const EMPTY: Record<TScope, string> = {
  all: "No pull requests yet. Each one shows up the next time something happens on it: opened, updated, reviewed or merged.",
  turn: "Nothing needs you right now.",
  mine: "You have no pull requests here yet.",
};

const PANEL =
  "flex h-full w-full flex-col overflow-hidden rounded-xl border border-subtle bg-surface-1 max-md:rounded-none max-md:border-0";

export function ReviewsPage({ workspaceSlug, reviewId }: { workspaceSlug: string; reviewId: string | undefined }) {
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
        <p className="text-14 text-secondary">Reviews could not be loaded. Check your connection.</p>
        <button type="button" className={cn(planningButton, "mt-4")} onClick={() => void mutate()}>
          Try again
        </button>
      </div>
    );
  if (data?.connected.length === 0)
    return (
      <div className={PANEL}>
        <ConnectFirst workspaceSlug={workspaceSlug} />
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
        <Link href={`/${workspaceSlug}/reviews/`} className={cn(planningButton, "mt-4")}>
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
      <header className="shrink-0 px-6 pt-5 pb-4 max-md:px-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-20 font-semibold text-primary">Reviews</h1>
            <p className="mt-1 text-13 text-secondary">Every pull request, and what each one is waiting for.</p>
          </div>
          {data && (
            <div className="flex min-w-0 items-center gap-2">
              {repositories.length > 1 && (
                <select
                  aria-label="Repository"
                  value={repository}
                  onChange={(event) => setRepository(event.target.value)}
                  className={cn(planningButton, "max-w-44 min-w-0 truncate font-medium")}
                >
                  <option value="">All repositories</option>
                  {repositories.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              )}
              <button
                type="button"
                aria-expanded={asksName}
                onClick={() => setIsEditing(!isEditing)}
                className={cn(planningButton, "flex max-w-52 min-w-0 items-center gap-1.5 font-medium")}
              >
                <UserRound className="size-3.5 shrink-0 text-tertiary" aria-hidden />
                <span className="truncate">{names.join(", ") || "Add your username"}</span>
              </button>
            </div>
          )}
        </div>
        <fieldset aria-label="Show" className="mt-4 inline-flex gap-1 rounded-lg bg-layer-1 p-1">
          {SCOPES.map(({ key, label }) => {
            const count = key === "turn" ? inScope(reviews, key, usernames).length : 0;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={scope === key}
                onClick={() => setScope(key)}
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-md px-3 text-13 font-medium text-secondary hover:text-primary",
                  scope === key && "bg-surface-1 text-primary shadow-raised-100 dark:bg-layer-3"
                )}
              >
                {label}
                {count > 0 && (
                  <span className="min-w-4 rounded-full bg-ember px-1 text-center text-10 leading-4 text-on-accent">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </fieldset>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 max-md:px-4 max-md:pb-24">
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
          !(asksName && names.length === 0) && (
            <p className="m-auto max-w-sm py-16 text-center text-14 leading-6 text-secondary">{EMPTY[scope]}</p>
          )
        )}
      </div>
    </div>
  );
}
