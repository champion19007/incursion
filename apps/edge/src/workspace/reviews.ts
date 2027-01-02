// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reviews: the pull requests of the connected repositories, as their webhooks last described them
// (hooks.ts). Server only (migration 61), reached through REST. A workspace holds no access token for
// any code host, so it shows what the host sent. The diff, a review and the merge need the reader's own
// GitHub token (agent/pull-request.ts), as the agent's code tools do (agent/code.ts).

import MarkdownIt from "markdown-it";
import type { TSqlLike } from "@incursion/edge-sync";
import { fail, ok, type TResult } from "../sql";
import { PROVIDERS, type TProvider, type TPullRequest } from "./hooks";
import { ROLE } from "./permissions";

const MAX_BODY = 20_000;
const MAX_LISTED = 300;
const MAX_REVIEWERS = 50;
const MAX_CHECKS = 50;

export type TReviewState = "pending" | "approved" | "changes" | "commented";
type TPerson = { name: string; avatar: string };
export type TReviewer = TPerson & { state: TReviewState };
export type TCheck = { name: string; state: "running" | "passed" | "failed" };

/** What one delivery says about a pull request, beyond hooks.ts's TPullRequest. */
type TDetails = {
  draft: boolean;
  /** Null when the payload does not name the author. */
  author: TPerson | null;
  head: string;
  /** The latest commit; Bitbucket sends its first 12 characters. */
  sha: string;
  base: string;
  body: string;
  additions: number | null;
  deletions: number | null;
  files: number | null;
  /** People this delivery mentions as reviewers; a null state leaves theirs as it was. */
  reviewers: (TPerson & { state: TReviewState | null })[];
  /** Whether everyone still to review is in `reviewers`, so anyone missing is no longer asked. */
  complete: boolean;
  openedAt: number | null;
  changedAt: number | null;
};

type TJson = Record<string, unknown>;
const record = (value: unknown): TJson =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as TJson) : {};
const list = (value: unknown): TJson[] => (Array.isArray(value) ? value.map(record) : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) ? value : null);
const seconds = (value: unknown) => {
  const ms = Date.parse(text(value));
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
};
const person = (name: unknown, avatar: unknown): TPerson => ({
  name: text(name).slice(0, 100),
  avatar: text(avatar).startsWith("https://") ? text(avatar).slice(0, 1000) : "",
});

/** Reads a pull request delivery, from the same payload hooks.ts's normalize() reads. */
export const readDetails = (provider: TProvider, payload: TJson, event: string): TDetails => {
  if (provider === "gitlab") {
    const mr = record(payload.object_attributes);
    const actor = record(payload.user);
    const states: Record<string, TReviewState> = {
      unreviewed: "pending",
      review_started: "pending",
      unapproved: "pending",
      reviewed: "commented",
      requested_changes: "changes",
      approved: "approved",
    };
    const reviewers: TDetails["reviewers"] = list(payload.reviewers).map((reviewer) =>
      Object.assign(person(reviewer.username, reviewer.avatar_url), { state: states[text(reviewer.state)] ?? null })
    );
    // "approval" and "unapproval" are one person's, "approved" and "unapproved" the one that settled it.
    const verdict = (
      { approved: "approved", approval: "approved", unapproved: "pending", unapproval: "pending" } as const
    )[text(mr.action)];
    if (verdict) reviewers.push({ ...person(actor.username, actor.avatar_url), state: verdict });
    return {
      draft: mr.draft === true || mr.work_in_progress === true,
      // GitLab names whoever acted; that is the author only when the ids match.
      author: actor.id !== undefined && actor.id === mr.author_id ? person(actor.username, actor.avatar_url) : null,
      head: text(mr.source_branch),
      sha: text(record(mr.last_commit).id),
      base: text(mr.target_branch),
      body: text(mr.description),
      additions: null,
      deletions: null,
      files: null,
      reviewers,
      complete: Array.isArray(payload.reviewers),
      openedAt: seconds(mr.created_at),
      changedAt: seconds(mr.updated_at),
    };
  }
  if (provider === "bitbucket") {
    const pr = record(payload.pullrequest);
    const face = (user: TJson) => person(user.nickname ?? user.display_name, record(record(user.links).avatar).href);
    const verdicts: Record<string, TReviewState> = { approved: "approved", changes_requested: "changes" };
    return {
      draft: pr.draft === true,
      author: pr.author ? face(record(pr.author)) : null,
      head: text(record(record(pr.source).branch).name),
      sha: text(record(record(pr.source).commit).hash),
      base: text(record(record(pr.destination).branch).name),
      body: text(pr.description),
      additions: null,
      deletions: null,
      files: null,
      reviewers: list(pr.participants)
        .filter((participant) => participant.role === "REVIEWER" || verdicts[text(participant.state)])
        .map((participant) =>
          Object.assign(face(record(participant.user)), { state: verdicts[text(participant.state)] ?? "pending" })
        ),
      complete: Array.isArray(pr.participants),
      openedAt: seconds(pr.created_on),
      changedAt: seconds(pr.updated_on),
    };
  }
  // GitHub, and Gitea and Gogs, which send GitHub's payloads.
  const pr = record(payload.pull_request);
  const face = (user: TJson) => person(user.login ?? user.username, user.avatar_url);
  const reviewers: TDetails["reviewers"] = [
    ...list(pr.requested_reviewers).map(face),
    ...list(pr.requested_teams).map((team) => person(`${text(team.name)} (team)`, "")),
  ].map((asked) => Object.assign(asked, { state: "pending" as const }));
  const author = pr.user ? face(record(pr.user)) : null;
  const verdict = {
    approved: "approved",
    changes_requested: "changes",
    commented: "commented",
    // A dismissed review counts for nothing until they review again.
    dismissed: "pending",
    pull_request_approved: "approved",
    pull_request_rejected: "changes",
  }[event === "pull_request_review" ? text(record(payload.review).state).toLowerCase() : event] as
    | TReviewState
    | undefined;
  // Gitea names the reviewer only as the sender. Authors commenting on their own work are not reviewers.
  const reviewer = face(record(record(payload.review).user ?? payload.sender));
  if (verdict && reviewer.name !== author?.name) reviewers.push({ ...reviewer, state: verdict });
  return {
    draft: pr.draft === true,
    author,
    head: text(record(pr.head).ref ?? pr.head_branch),
    sha: text(record(pr.head).sha),
    base: text(record(pr.base).ref ?? pr.base_branch),
    body: text(pr.body),
    additions: count(pr.additions),
    deletions: count(pr.deletions),
    files: count(pr.changed_files),
    reviewers,
    complete: Array.isArray(pr.requested_reviewers),
    openedAt: seconds(pr.created_at),
    changedAt: seconds(pr.updated_at),
  };
};

/** Who has reviewed or is asked to, after one more delivery. */
export const mergeReviewers = (stored: TReviewer[], { reviewers, complete }: TDetails): TReviewer[] => {
  const named = new Set(reviewers.map((reviewer) => reviewer.name));
  // Someone who was asked and is no longer listed was removed; a review already given stays.
  const people = new Map(
    stored
      .filter((reviewer) => !complete || reviewer.state !== "pending" || named.has(reviewer.name))
      .map((reviewer) => [reviewer.name, reviewer])
  );
  for (const reviewer of reviewers) {
    if (!reviewer.name) continue;
    const before = people.get(reviewer.name)?.state;
    // A later comment does not undo an approval or a request for changes.
    const settled = reviewer.state === "commented" && (before === "approved" || before === "changes");
    people.set(reviewer.name, {
      ...reviewer,
      state: settled ? before : (reviewer.state ?? before ?? "pending"),
    });
  }
  return [...people.values()].slice(0, MAX_REVIEWERS);
};

const parseReviewers = (value: unknown): TReviewer[] => JSON.parse(String(value ?? "[]")) as TReviewer[];

/** Keeps the pull request as this delivery describes it. */
export const savePullRequest = (
  sql: TSqlLike,
  integration: { id: string; projectId: string; provider: TProvider; repository: string },
  pr: TPullRequest,
  details: TDetails,
  nowSeconds: number
) => {
  const stored = sql
    .exec(
      "SELECT reviewers, changed_at FROM pull_requests WHERE integration_id = ? AND number = ?",
      integration.id,
      pr.number
    )
    .toArray()[0];
  const changedAt = details.changedAt ?? nowSeconds;
  // Deliveries can arrive out of order: an older one must not bring back an older state.
  if (stored && changedAt < Number(stored.changed_at)) return;
  sql.exec(
    `INSERT INTO pull_requests (id, project_id, integration_id, provider, repository, number, title, url, status, draft,
       author, author_avatar, head, head_sha, base, body, additions, deletions, files, reviewers, opened_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (integration_id, number) DO UPDATE SET
       title = excluded.title, url = excluded.url, status = excluded.status, draft = excluded.draft,
       author = coalesce(nullif(excluded.author, ''), author),
       author_avatar = coalesce(nullif(excluded.author_avatar, ''), author_avatar),
       checks = CASE WHEN excluded.head_sha IN ('', head_sha) THEN checks ELSE '{}' END,
       head_sha = coalesce(nullif(excluded.head_sha, ''), head_sha),
       head = excluded.head, base = excluded.base, body = excluded.body,
       additions = coalesce(excluded.additions, additions), deletions = coalesce(excluded.deletions, deletions),
       files = coalesce(excluded.files, files), reviewers = excluded.reviewers, changed_at = excluded.changed_at`,
    crypto.randomUUID(),
    integration.projectId,
    integration.id,
    integration.provider,
    integration.repository,
    pr.number,
    pr.title.slice(0, 500),
    pr.url,
    pr.status,
    details.draft ? 1 : 0,
    details.author?.name ?? "",
    details.author?.avatar ?? "",
    details.head.slice(0, 255),
    details.sha.slice(0, 64),
    details.base.slice(0, 255),
    details.body.slice(0, MAX_BODY),
    details.additions,
    details.deletions,
    details.files,
    JSON.stringify(mergeReviewers(parseReviewers(stored?.reviewers), details)),
    details.openedAt ?? changedAt,
    changedAt
  );
};

/** One check result: GitHub's check suites and commit statuses, GitLab's pipelines, Bitbucket's build statuses. */
export const readCheck = (provider: TProvider, payload: TJson, event: string) => {
  let commit: unknown, key: unknown, name: unknown, outcome: unknown;
  if (provider === "gitlab") {
    const pipeline = record(payload.object_attributes);
    [commit, key, name, outcome] = [pipeline.sha, "pipeline", "Pipeline", pipeline.status];
  } else if (provider === "bitbucket") {
    const status = record(payload.commit_status);
    const address = text(record(record(status.links).commit).href);
    [commit, key, name, outcome] = [address.split("/").pop(), status.key, status.name ?? status.key, status.state];
  } else if (event === "check_suite") {
    // GitHub Actions makes one suite per workflow, all under the same name, so the id tells them apart.
    const suite = record(payload.check_suite);
    [commit, key, name] = [suite.head_sha, `suite ${String(suite.id)}`, record(suite.app).name];
    outcome = suite.conclusion ?? suite.status;
  } else [commit, key, name, outcome] = [payload.sha, payload.context, payload.context, payload.state];
  const word = text(outcome).toLowerCase();
  const state: TCheck["state"] = /^(success|successful|neutral|skipped)$/.test(word)
    ? "passed"
    : /^(failure|failed|error|timed_out|startup_failure|action_required|cancell?ed|stopped)$/.test(word)
      ? "failed"
      : "running";
  return { commit: text(commit), key: text(key).slice(0, 100), check: { name: text(name).slice(0, 100), state } };
};

/** Keeps a check result on the pull requests whose latest commit it is for. */
export const saveCheck = (sql: TSqlLike, integrationId: string, result: ReturnType<typeof readCheck>) => {
  const { commit, key, check } = result;
  if (commit.length < 12 || !key) return;
  const rows = sql
    .exec(
      "SELECT id, checks FROM pull_requests WHERE integration_id = ? AND head_sha IN (?, ?)",
      integrationId,
      commit,
      commit.slice(0, 12)
    )
    .toArray();
  for (const row of rows) {
    const checks = { ...(JSON.parse(String(row.checks)) as Record<string, TCheck>), [key]: check };
    if (Object.keys(checks).length > MAX_CHECKS) continue;
    sql.exec("UPDATE pull_requests SET checks = ? WHERE id = ?", JSON.stringify(checks), row.id);
  }
};

// Reading. Project members and admins see a project's pull requests; guests do not.

const SEEN = `FROM pull_requests r JOIN projects p ON p.id = r.project_id AND p.archived_at IS NULL
  JOIN project_members m ON m.project_id = r.project_id AND m.user_id = ? AND m.role >= ${ROLE.MEMBER}`;
const COLUMNS = `r.id, r.project_id, r.provider, r.repository, r.number, r.title, r.url, r.status, r.draft, r.author,
  r.author_avatar, r.head, r.base, r.additions, r.deletions, r.files, r.reviewers, r.checks, r.opened_at, r.changed_at`;

const view = (row: TJson) => ({
  ...row,
  draft: row.draft === 1,
  reviewers: parseReviewers(row.reviewers),
  checks: Object.values(JSON.parse(String(row.checks)) as Record<string, TCheck>),
});

/** Every pull request this person can see, open ones first, with their account names on each code host. */
export const listPullRequests = (sql: TSqlLike, actorId: string) => {
  const rows = sql
    .exec(`SELECT ${COLUMNS} ${SEEN} ORDER BY r.status = 'open' DESC, r.changed_at DESC LIMIT ?`, actorId, MAX_LISTED)
    .toArray();
  // A repository connected to two projects sends each of them the same pull request.
  const byUrl = new Map(rows.toReversed().map((row) => [row.url, row]));
  const work = new Map<unknown, unknown[]>();
  for (const { url, work_item } of sql
    .exec(
      `SELECT DISTINCT r.url, p.identifier || '-' || w.sequence_id AS work_item
         FROM pull_requests r CROSS JOIN work_item_links l ON l.url = r.url
         JOIN work_items w ON w.id = l.work_item_id AND w.archived_at IS NULL JOIN projects p ON p.id = w.project_id
         JOIN project_members m ON m.project_id = w.project_id AND m.user_id = ? AND m.role >= ${ROLE.MEMBER}`,
      actorId
    )
    .toArray())
    work.set(url, [...(work.get(url) ?? []), work_item]);
  return {
    pull_requests: rows
      .filter((row) => byUrl.get(row.url) === row)
      .map((row) => Object.assign(view(row), { work_item_keys: work.get(row.url) ?? [] })),
    usernames: Object.fromEntries(
      sql
        .exec("SELECT provider, username FROM code_usernames WHERE user_id = ?", actorId)
        .toArray()
        .map((row) => [String(row.provider), String(row.username)])
    ),
    connected: sql
      .exec(
        `SELECT DISTINCT i.provider FROM agile_integrations i
         JOIN project_members m ON m.project_id = i.project_id AND m.user_id = ? AND m.role >= ${ROLE.MEMBER}
         WHERE i.provider != 'slack' ORDER BY i.provider`,
        actorId
      )
      .toArray()
      .map((row) => String(row.provider)),
  };
};

// Raw HTML is escaped and script links are refused by markdown-it itself. Images stay out: loading one
// would tell its host who opened the page.
const md = new MarkdownIt({ html: false, linkify: true }).disable("image");
md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
  tokens[index]!.attrSet("target", "_blank");
  tokens[index]!.attrSet("rel", "noopener noreferrer nofollow");
  return self.renderToken(tokens, index, options);
};

/** Markdown as safe HTML. Templates leave their instructions in HTML comments, which no code host shows. */
export const renderMarkdown = (body: string) => md.render(body.replaceAll(/<!--[\s\S]*?-->/g, ""));

/** One pull request with its description as HTML and the work items linked to it. */
export const pullRequestDetail = (sql: TSqlLike, actorId: string, pullRequestId: string): TResult<TJson> => {
  const row = sql.exec(`SELECT r.body, ${COLUMNS} ${SEEN} WHERE r.id = ?`, actorId, pullRequestId).toArray()[0];
  if (!row) return fail(404, "pull_request_not_found");
  const { body, ...rest } = row;
  return ok({
    ...view(rest),
    description_html: renderMarkdown(String(body)),
    work_items: sql
      .exec(
        `SELECT DISTINCT w.id, w.name, w.sequence_id, p.identifier, s.name AS state, s.state_group
         FROM work_item_links l JOIN work_items w ON w.id = l.work_item_id JOIN projects p ON p.id = w.project_id
         JOIN project_members m ON m.project_id = w.project_id AND m.user_id = ? AND m.role >= ${ROLE.MEMBER}
         LEFT JOIN states s ON s.id = w.state_id
         WHERE l.url = ? AND w.archived_at IS NULL ORDER BY p.identifier, w.sequence_id`,
        actorId,
        row.url
      )
      .toArray(),
  });
};

/** The GitHub repositories connected to projects this person is a member of, for the agent (agent/code.ts). */
export const codeRepositories = (sql: TSqlLike, actorId: string) =>
  sql
    .exec(
      `SELECT DISTINCT i.repository FROM agile_integrations i
       JOIN projects p ON p.id = i.project_id AND p.archived_at IS NULL
       JOIN project_members m ON m.project_id = i.project_id AND m.user_id = ? AND m.role >= ${ROLE.MEMBER}
       WHERE i.provider = 'github' AND i.is_active = 1 ORDER BY i.repository`,
      actorId
    )
    .toArray()
    .map((row) => String(row.repository));

/** Saves the actor's account name on a code host, which only decides what their own lists show. */
export const setCodeUsername = (sql: TSqlLike, actorId: string, input: TJson): TResult<null> => {
  const provider = text(input.provider);
  const username = text(input.username).trim().replace(/^@/, "");
  if (!(PROVIDERS as readonly string[]).includes(provider)) return fail(400, "unknown_provider");
  if (username.length > 100) return fail(400, "username_too_long");
  if (username) {
    sql.exec(
      `INSERT INTO code_usernames (user_id, provider, username) VALUES (?, ?, ?)
       ON CONFLICT (user_id, provider) DO UPDATE SET username = excluded.username`,
      actorId,
      provider,
      username
    );
  } else sql.exec("DELETE FROM code_usernames WHERE user_id = ? AND provider = ?", actorId, provider);
  return ok(null);
};
