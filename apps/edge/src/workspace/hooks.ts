// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Provider connections (Phase 4l): GitHub, GitLab and Bitbucket webhooks that create and update
// work, add comments, and move work named in commit messages (Django:
// app/views/agile_integrations.py).
//
// - The signing secret is not stored. It is derived from SESSION_SECRET, the workspace and the
//   connection, so it is in no database, operation log, backup or browser copy. The label below
//   cannot be a session token's signed text (those start "v1."), so neither helps forge the other.
// - The Worker checks the signature before it wakes the workspace's Durable Object.
// - A delivery's changes are ordinary operations submitted as the connection's owner, so the
//   usual permission checks and the operation log apply.

import type { TSqlLike } from "@plane/edge-sync";
import { canConfigureAgile } from "./permissions";
import { readCheck, readDetails, saveCheck, savePullRequest } from "./reviews";
import { one, projectRole, reject, Rejection, rowOf, type TFieldSpec, type TPrepared } from "./sync/rows";
import type { TOperation, TRow } from "./sync/types";
import { id, InvalidField, oneOf, type TParser } from "./sync/validate";

export const PROVIDERS = ["github", "gitlab", "bitbucket", "gogs"] as const;
export type TProvider = (typeof PROVIDERS)[number];
/** Slack connections post out (workspace/slack.ts); they receive no webhooks. */
const CONNECTION_PROVIDERS = [...PROVIDERS, "slack"] as const;
export const MAX_HOOK_BYTES = 1_000_000;
const MAX_CONNECTIONS = 20;
const MAX_COMMITS = 100;
const MAX_PR_REFERENCES = 20;

const repository: TParser = (value, field) => {
  if (typeof value !== "string" || !/^[\w.\-/]{1,255}$/.test(value)) {
    throw new InvalidField(field, "must be a repository path such as owner/repository");
  }
  return value;
};

export const INTEGRATION_FIELDS: Record<"agile_integration" | "agile_delivery", Record<string, TFieldSpec>> = {
  agile_integration: {
    project_id: { parse: id, required: true, createOnly: true },
    provider: { parse: oneOf(...CONNECTION_PROVIDERS), required: true, createOnly: true },
    repository: { parse: repository, required: true, createOnly: true },
  },
  // Written by the server only.
  agile_delivery: {},
};

type TInput = { sql: TSqlLike; actorId: string; op: TOperation; fields: TRow; existing: TRow | undefined; stamp: TRow };

/** Project admins add and remove connections; a connection is never edited. */
export const prepareIntegration = ({ sql, actorId, op, fields, existing, stamp }: TInput): TPrepared => {
  const projectId = String(existing?.project_id ?? fields.project_id);
  if (!rowOf(sql, "project", projectId)) throw new Rejection(404, "project_not_found");
  reject(canConfigureAgile(projectRole(sql, actorId, projectId)));
  if (op.type === "update") throw new Rejection(400, "integration_not_editable");
  if (op.type === "delete") return { fields: {}, projectId, ownerId: null, resync: [] };
  const count = Number(one(sql, "SELECT count(*) AS n FROM agile_integrations WHERE project_id = ?", projectId)?.n);
  if (count >= MAX_CONNECTIONS) throw new Rejection(400, "too_many_integrations");
  return { fields: { ...fields, is_active: 1, ...stamp }, projectId, ownerId: null, resync: [] };
};

// Secrets and signatures

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The signature of a message with a shared secret, as hex. */
export const hmacHex = async (key: string, message: BufferSource) => {
  const imported = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return hex(await crypto.subtle.sign("HMAC", imported, message));
};

/** The SHA-256 of bytes or text, as hex. */
export const sha256Hex = async (value: BufferSource | string) =>
  hex(await crypto.subtle.digest("SHA-256", typeof value === "string" ? encoder.encode(value) : value));

/** The connection's signing secret: 64 hex characters. */
export const webhookSecret = (sessionSecret: string, workspaceId: string, integrationId: string) => {
  if (!sessionSecret || sessionSecret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return hmacHex(sessionSecret, encoder.encode(`agile-webhook:v1:${workspaceId}:${integrationId}`));
};

/** Compares without stopping at the first difference, so timing reveals nothing about the secret. */
const sameText = (a: string, b: string) => {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let difference = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1)
    difference |= left[index]! ^ (right[index % (right.length || 1)] ?? 0);
  return difference === 0;
};

/**
 * Which providers' signature the request carries correctly (GitHub, Bitbucket and Gogs sign the
 * body; GitLab sends the secret).
 */
export const verifiedProviders = async (secret: string, headers: Headers, body: ArrayBuffer): Promise<TProvider[]> => {
  const digest = await hmacHex(secret, body);
  const expected = `sha256=${digest}`;
  const verified: TProvider[] = [];
  if (sameText(headers.get("x-hub-signature-256") ?? "", expected)) verified.push("github");
  if (sameText(headers.get("x-hub-signature") ?? "", expected)) verified.push("bitbucket");
  if (sameText(headers.get("x-gitlab-token") ?? "", secret)) verified.push("gitlab");
  // Gogs: the same HMAC-SHA256 of the body, as plain hex.
  if (sameText(headers.get("x-gogs-signature") ?? "", digest)) verified.push("gogs");
  return verified;
};

// Reading a delivery

type TJson = Record<string, unknown>;
const record = (value: unknown): TJson =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as TJson) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");

export type TPullRequest = {
  number: string;
  title: string;
  url: string;
  status: "open" | "merged" | "closed";
  /** Where work item references are looked for: title, description and branch name. */
  text: string;
};

export type TDelivery = {
  kind: "issue" | "comment" | "push" | "pull_request" | "check" | "ignored";
  repository: string;
  issue: { key: string; name: unknown; body: string; closed: boolean } | null;
  comment: { key: string; body: unknown } | null;
  commits: { id: string; message: unknown }[];
  pullRequest?: TPullRequest | null;
};

const pullRequest = (
  number: unknown,
  title: unknown,
  url: unknown,
  status: TPullRequest["status"],
  ...searchable: unknown[]
): TPullRequest => ({
  number: key(number),
  title: text(title),
  url: text(url),
  status,
  text: searchable.map(text).join("\n"),
});

const key = (value: unknown) => (value === undefined || value === null ? "" : String(value));
const kindOf = (event: string, names: Record<string, TDelivery["kind"]>): TDelivery["kind"] =>
  names[event] ?? "ignored";

/** A provider's payload in one shape. `event` is the X-GitHub-Event or X-Event-Key header. */
export const normalize = (provider: TProvider, payload: TJson, event: string): TDelivery => {
  // Gogs sends GitHub's payloads, with the pull request's branch as head_branch.
  if (provider === "github" || provider === "gogs") {
    const kind = kindOf(event, {
      issue_comment: "comment",
      issues: "issue",
      push: "push",
      pull_request: "pull_request",
      pull_request_review: "pull_request",
      // Gitea's names for a review.
      pull_request_approved: "pull_request",
      pull_request_rejected: "pull_request",
      check_suite: "check",
      status: "check",
    });
    const issue = payload.issue ? record(payload.issue) : null;
    const comment = payload.comment ? record(payload.comment) : null;
    const pr = record(payload.pull_request);
    return {
      kind,
      pullRequest:
        kind === "pull_request"
          ? pullRequest(
              pr.number,
              pr.title,
              pr.html_url,
              // A review's payload has only the time of the merge.
              pr.merged === true || pr.merged_at ? "merged" : pr.state === "closed" ? "closed" : "open",
              pr.title,
              pr.body,
              record(pr.head).ref ?? pr.head_branch
            )
          : null,
      repository: text(record(payload.repository).full_name),
      issue: issue && {
        key: key(issue.id),
        name: issue.title,
        body: text(issue.body),
        closed: issue.state === "closed",
      },
      comment: comment && { key: key(comment.id), body: comment.body ?? "" },
      commits:
        kind === "push"
          ? list(payload.commits)
              .map(record)
              .map((commit) => ({ id: key(commit.id), message: commit.message ?? "" }))
          : [],
    };
  }
  if (provider === "gitlab") {
    const objectKind = text(payload.object_kind);
    const kind = kindOf(objectKind, {
      note: "comment",
      issue: "issue",
      push: "push",
      merge_request: "pull_request",
      pipeline: "check",
    });
    const attributes = record(payload.object_attributes);
    if (kind === "pull_request") {
      return {
        kind,
        repository: text(record(payload.project).path_with_namespace),
        issue: null,
        comment: null,
        commits: [],
        pullRequest: pullRequest(
          attributes.iid,
          attributes.title,
          attributes.url,
          attributes.state === "merged" ? "merged" : attributes.state === "opened" ? "open" : "closed",
          attributes.title,
          attributes.description,
          attributes.source_branch
        ),
      };
    }
    const raw = objectKind === "note" ? payload.issue : payload.object_attributes;
    const issue = raw ? record(raw) : null;
    return {
      kind,
      repository: text(record(payload.project).path_with_namespace),
      issue: issue && {
        key: key(issue.id),
        name: issue.title,
        body: text(issue.description),
        closed: issue.state === "closed",
      },
      comment: objectKind === "note" ? { key: key(attributes.id), body: attributes.note ?? "" } : null,
      commits:
        kind === "push"
          ? list(payload.commits)
              .map(record)
              .map((commit) => ({ id: key(commit.id), message: commit.message ?? "" }))
          : [],
    };
  }
  const kind = kindOf(event, {
    "issue:comment_created": "comment",
    "issue:created": "issue",
    "issue:updated": "issue",
    "repo:push": "push",
    "pullrequest:created": "pull_request",
    "pullrequest:updated": "pull_request",
    "pullrequest:fulfilled": "pull_request",
    "pullrequest:rejected": "pull_request",
    "pullrequest:approved": "pull_request",
    "pullrequest:unapproved": "pull_request",
    "pullrequest:changes_request_created": "pull_request",
    "pullrequest:changes_request_removed": "pull_request",
    "repo:commit_status_created": "check",
    "repo:commit_status_updated": "check",
  });
  if (kind === "pull_request") {
    const pr = record(payload.pullrequest);
    return {
      kind,
      repository: text(record(payload.repository).full_name),
      issue: null,
      comment: null,
      commits: [],
      pullRequest: pullRequest(
        pr.id,
        pr.title,
        record(record(pr.links).html).href,
        pr.state === "MERGED" ? "merged" : pr.state === "OPEN" ? "open" : "closed",
        pr.title,
        pr.description,
        record(record(pr.source).branch).name
      ),
    };
  }
  const issue = payload.issue ? record(payload.issue) : null;
  const comment = payload.comment ? record(payload.comment) : null;
  return {
    kind,
    repository: text(record(payload.repository).full_name),
    issue: issue && {
      key: key(issue.id),
      name: issue.title,
      body: text(record(issue.content).raw),
      closed: issue.state === "resolved" || issue.state === "closed",
    },
    comment: comment && { key: key(comment.id), body: record(comment.content).raw ?? "" },
    commits:
      kind === "push"
        ? list(record(payload.push).changes)
            .flatMap((change) => list(record(change).commits))
            .map(record)
            .map((commit) => ({ id: key(commit.hash), message: commit.message ?? "" }))
        : [],
  };
};

/** Django's slugify for a state's name: "In Progress" is named "in-progress" in a commit message. */
export const slugify = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[^\p{ASCII}]/gu, "")
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/[-\s]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");

/** Status commands in commit messages, e.g. "QA-12 #in-progress": work item number to [state slug, commit]. */
export const commitCommands = (identifier: string, commits: TDelivery["commits"]) => {
  const commands = new Map<number, [slug: string, commitId: string]>();
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const commit of commits) {
    const pattern = new RegExp(`\\b${escaped}-(\\d+)\\s+#([a-z0-9][\\w-]*)`, "gi");
    // A later commit in the push wins.
    for (const match of String(commit.message).matchAll(pattern)) {
      commands.set(Number(match[1]), [match[2]!.toLowerCase(), commit.id.slice(0, 12)]);
    }
  }
  return commands;
};

/** Work item numbers a pull request names, e.g. "QA-12" in its title, description or branch "qa-12-fix". */
export const referencedItems = (identifier: string, searchIn: string) => {
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const numbers = [...searchIn.matchAll(new RegExp(`\\b${escaped}-(\\d+)\\b`, "gi"))].map((match) => Number(match[1]));
  return [...new Set(numbers)].slice(0, MAX_PR_REFERENCES);
};

/** Each work item kind's allowed states (agile workflows); an empty list allows any state. */
const workflowsOf = (sql: TSqlLike, projectId: string): Record<string, string[]> => {
  try {
    return JSON.parse(
      String(one(sql, "SELECT workflows FROM agile_configs WHERE project_id = ?", projectId)?.workflows ?? "{}")
    ) as Record<string, string[]>;
  } catch {
    return {};
  }
};

// Applying a delivery

export type THookResult = { status: number; body: TJson };
const refuse = (status: number, error: string): THookResult => ({ status, body: { error } });
/** A result as it crosses from the Durable Object to the Worker: the body as JSON text. */
export const hookAnswer = (result: THookResult) => ({ status: result.status, body: JSON.stringify(result.body) });

/** An id for a row a delivery creates, from the provider's own id: a redelivery finds the same row. */
export const hookRowId = async (integrationId: string, kind: string, rowKey: string) => {
  const hash = await sha256Hex([integrationId, kind, rowKey].join("\n"));
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
};

/** What the Worker hands over: the request, already verified. */
export type THookRequest = Omit<THookInput, "ids" | "payload"> & { body: string };

export type THookInput = {
  integrationId: string;
  /** The providers whose signature the Worker verified on this request. */
  verified: TProvider[];
  event: string;
  payload: unknown;
  /** SHA-256 of the body: a replay is answered from the stored result. */
  eventKey: string;
  /** Ids for the rows this delivery may create, derived from the provider's own ids. */
  ids: { issue: string; comment: string; delivery: string };
};

type TDeps = {
  sql: TSqlLike;
  /** Commits an operation as a person, with the usual checks; true when it was accepted. */
  submit: (
    actorId: string,
    entity: TOperation["entity"],
    type: TOperation["type"],
    entityId: string,
    fields: TRow
  ) => boolean;
  /** Writes a server-only row. */
  record: (entityId: string, fields: TRow, projectId: string) => void;
  nowSeconds: number;
};

/** Handles one verified delivery (Django: AgileProviderReceiver.post). Synchronous: one Durable Object turn. */
export const applyDelivery = ({ sql, submit, record: store, nowSeconds }: TDeps, input: THookInput): THookResult => {
  const integration = one(sql, "SELECT * FROM agile_integrations WHERE id = ? AND is_active = 1", input.integrationId);
  const project = integration && rowOf(sql, "project", String(integration.project_id));
  if (!integration || !project || project.archived_at !== null) return refuse(404, "not_found");
  const provider = integration.provider as TProvider;
  if (!input.verified.includes(provider)) return refuse(403, "invalid_webhook_signature");
  const projectId = String(project.id);
  const ownerId = String(integration.created_by);
  // The owner's own rights decide what a delivery may change.
  const member = one(sql, "SELECT role FROM members WHERE user_id = ?", ownerId);
  if (!member || Number(member.role) < 15 || projectRole(sql, ownerId, projectId) !== 20) {
    return refuse(403, "connection_owner_not_admin");
  }
  const delivery = normalize(provider, record(input.payload), input.event);
  if (delivery.repository !== integration.repository) return refuse(403, "repository_mismatch");
  // Not kept as a delivery: they are many, change no work, and repeating one changes nothing.
  if (delivery.kind === "check") {
    saveCheck(sql, input.integrationId, readCheck(provider, record(input.payload), input.event));
    return { status: 200, body: { processed: true, changed: 0 } };
  }
  const previous = one(
    sql,
    "SELECT result FROM agile_deliveries WHERE integration_id = ? AND event_key = ?",
    input.integrationId,
    input.eventKey
  );
  if (previous) return { status: 200, body: { duplicate: true, ...(JSON.parse(String(previous.result)) as TJson) } };

  let changed = 0;
  const skipped: TJson[] = [];
  if ((delivery.kind === "issue" || delivery.kind === "comment") && delivery.issue) {
    if (!delivery.issue.key) return refuse(400, "missing_issue_id");
    const itemId = input.ids.issue;
    const item = one(sql, "SELECT id FROM work_items WHERE id = ? AND project_id = ?", itemId, projectId);
    if (delivery.kind === "issue") {
      const name = delivery.issue.name;
      if (typeof name !== "string" || name.length < 1 || name.length > 255) return refuse(400, "invalid_title");
      if (delivery.issue.body.length > 100_000) return refuse(400, "description_too_long");
      const group = delivery.issue.closed ? "completed" : "unstarted";
      const stateName = delivery.issue.closed ? "Provider done" : "Provider open";
      let stateId = one(
        sql,
        "SELECT id FROM states WHERE project_id = ? AND (state_group = ? OR name = ?) ORDER BY state_group = ? DESC, sort_order, id",
        projectId,
        group,
        stateName,
        group
      )?.id;
      if (stateId === undefined) {
        stateId = crypto.randomUUID();
        const made = submit(ownerId, "state", "create", String(stateId), {
          project_id: projectId,
          name: stateName,
          color: "#0088aa",
          state_group: group,
        });
        if (!made) return refuse(400, "state_refused");
      }
      const fields = {
        name,
        description_html: `<p>${escapeHtml(delivery.issue.body).replaceAll("\n", "<br>")}</p>`,
        state_id: stateId,
      };
      const saved = item
        ? submit(ownerId, "work_item", "update", itemId, fields)
        : submit(ownerId, "work_item", "create", itemId, { project_id: projectId, ...fields });
      if (!saved) return refuse(400, "work_item_refused");
      if (!one(sql, "SELECT 1 FROM agile_items WHERE id = ?", itemId)) {
        submit(ownerId, "agile_item", "create", itemId, { version: 0, kind: "issue" });
      }
      changed = 1;
    } else if (item && delivery.comment) {
      const content = delivery.comment.body;
      if (typeof content !== "string" || content.length < 1 || content.length > 50_000) {
        return refuse(400, "invalid_comment");
      }
      if (!one(sql, "SELECT 1 FROM comments WHERE id = ?", input.ids.comment)) {
        const made = submit(ownerId, "comment", "create", input.ids.comment, {
          work_item_id: itemId,
          body_html: `<p>From ${provider}</p><p>${escapeHtml(content)}</p>`,
        });
        if (!made) return refuse(400, "comment_refused");
      }
      changed = 1;
    }
  } else if (delivery.kind === "push") {
    if (delivery.commits.length > MAX_COMMITS) return refuse(400, "too_many_commits");
    if (delivery.commits.some((commit) => typeof commit.message !== "string" || commit.message.length > 10_000)) {
      return refuse(400, "invalid_commit_message");
    }
    const states = new Map(
      sql
        .exec("SELECT id, name FROM states WHERE project_id = ?", projectId)
        .toArray()
        .map((state) => [slugify(String(state.name)), String(state.id)])
    );
    const workflows = workflowsOf(sql, projectId);
    const commands = [...commitCommands(String(project.identifier), delivery.commits)].toSorted(([a], [b]) => a - b);
    for (const [sequence, [slug]] of commands) {
      const reference = `${String(project.identifier)}-${sequence}`;
      const item = one(
        sql,
        `SELECT w.id, w.state_id, w.parent_id, a.kind FROM work_items w LEFT JOIN agile_items a ON a.id = w.id
         WHERE w.project_id = ? AND w.sequence_id = ? AND w.archived_at IS NULL`,
        projectId,
        sequence
      );
      const stateId = states.get(slug);
      if (!item || !stateId) {
        skipped.push({ reference, state: slug, reason: item ? "unknown state" : "unknown item" });
        continue;
      }
      const allowed = workflows[String(item.kind ?? (item.parent_id ? "task" : "story"))] ?? [];
      if (allowed.length > 0 && !allowed.includes(stateId)) {
        skipped.push({ reference, state: slug, reason: "outside workflow" });
        continue;
      }
      if (item.state_id === stateId) continue;
      if (submit(ownerId, "work_item", "update", String(item.id), { state_id: stateId })) changed += 1;
      else skipped.push({ reference, state: slug, reason: "refused" });
    }
  } else if (delivery.kind === "pull_request" && delivery.pullRequest) {
    const pr = delivery.pullRequest;
    if (!pr.number || !pr.url.startsWith("https://") || pr.url.length > 2000)
      return refuse(400, "invalid_pull_request");
    if (pr.text.length > 100_000) return refuse(400, "description_too_long");
    savePullRequest(
      sql,
      { id: input.integrationId, projectId, provider, repository: delivery.repository },
      pr,
      readDetails(provider, record(input.payload), input.event),
      nowSeconds
    );
    // The link on each named work item shows the pull request and where it stands.
    const title = `PR #${pr.number} · ${pr.status} · ${pr.title}`.slice(0, 255);
    const workflows = workflowsOf(sql, projectId);
    for (const sequence of referencedItems(String(project.identifier), pr.text)) {
      const reference = `${String(project.identifier)}-${sequence}`;
      const item = one(
        sql,
        `SELECT w.id, w.state_id, w.parent_id, a.kind, s.state_group FROM work_items w
         LEFT JOIN agile_items a ON a.id = w.id LEFT JOIN states s ON s.id = w.state_id
         WHERE w.project_id = ? AND w.sequence_id = ? AND w.archived_at IS NULL`,
        projectId,
        sequence
      );
      if (!item) {
        skipped.push({ reference, reason: "unknown item" });
        continue;
      }
      const itemId = String(item.id);
      const link = one(sql, "SELECT id, title FROM work_item_links WHERE work_item_id = ? AND url = ?", itemId, pr.url);
      const linked = link
        ? link.title === title || submit(ownerId, "work_item_link", "update", String(link.id), { title })
        : submit(ownerId, "work_item_link", "create", crypto.randomUUID(), {
            work_item_id: itemId,
            url: pr.url,
            title,
          });
      if (!linked) {
        skipped.push({ reference, reason: "refused" });
        continue;
      }
      changed += 1;
      // An open pull request means work has started (as in Linear): a not-yet-started item moves to In Progress.
      if (pr.status === "open" && (item.state_group === "backlog" || item.state_group === "unstarted")) {
        const startedId = one(
          sql,
          "SELECT id FROM states WHERE project_id = ? AND state_group = 'started' ORDER BY sort_order, id",
          projectId
        )?.id;
        const allowed = workflows[String(item.kind ?? (item.parent_id ? "task" : "story"))] ?? [];
        if (startedId !== undefined && (allowed.length === 0 || allowed.includes(String(startedId)))) {
          if (!submit(ownerId, "work_item", "update", itemId, { state_id: startedId })) {
            skipped.push({ reference, reason: "refused" });
          }
        }
        continue;
      }
      if (pr.status !== "merged") continue;
      // A merge finishes the work, unless it is already finished or was cancelled on purpose.
      if (item.state_group === "completed" || item.state_group === "cancelled") continue;
      const doneId = one(
        sql,
        "SELECT id FROM states WHERE project_id = ? AND state_group = 'completed' ORDER BY sort_order, id",
        projectId
      )?.id;
      const allowed = workflows[String(item.kind ?? (item.parent_id ? "task" : "story"))] ?? [];
      if (doneId === undefined) skipped.push({ reference, reason: "no completed state" });
      else if (allowed.length > 0 && !allowed.includes(String(doneId))) {
        skipped.push({ reference, reason: "outside workflow" });
      } else if (!submit(ownerId, "work_item", "update", itemId, { state_id: doneId })) {
        skipped.push({ reference, reason: "refused" });
      }
    }
  }
  const result: TJson = { processed: delivery.kind !== "ignored", changed };
  if ((delivery.kind === "push" || delivery.kind === "pull_request") && skipped.length > 0) {
    result.skipped_commands = skipped;
  }
  store(
    input.ids.delivery,
    {
      project_id: projectId,
      integration_id: input.integrationId,
      event_key: input.eventKey,
      event: delivery.kind,
      result: JSON.stringify(result),
      created_by: ownerId,
      created_at: nowSeconds,
      updated_at: nowSeconds,
    },
    projectId
  );
  return { status: 200, body: result };
};
