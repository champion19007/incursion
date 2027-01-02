// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The AI agent's tools for code: reading the connected GitHub repositories, reviewing pull requests and
// proposing changes to them, with the person's own GitHub token. Nothing is run here: GitHub's checks do
// that. The model reads text written by other people, so what it can reach is kept small:
// - only repositories connected to a project this person is a member of, whatever else the token opens;
// - never the default branch, only a new branch or the branch of an open pull request;
// - never .github/, whose workflows run with the repository's secrets.
// As with every change the agent makes, the person approves each one first (run.ts).

import { authStub } from "../auth/stub";
import { HttpError } from "../http";
import { ToolError, type TMcpTool } from "../mcp/tools";
import type { TResult } from "../sql";
import { PROVIDERS } from "./providers";

const API = "https://api.github.com";
const MAX_CHANGES = 50;
const MAX_LOG_CHARS = 12_000;

type TJson = Record<string, any>;
export type TContext = Parameters<TMcpTool["run"]>[0];

const request = (token: string, path: string, init: RequestInit = {}) =>
  fetch(`${API}${path}`, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "Incursion",
      "x-github-api-version": "2022-11-28",
    },
  });

/** Everyone a person can keep a key for: the AI companies, and GitHub for these tools. */
export const KEY_HOLDERS = {
  ...PROVIDERS,
  github: {
    name: "GitHub",
    keyUrl:
      "https://github.com/settings/personal-access-tokens/new?name=Incursion&contents=write&pull_requests=write&issues=write&actions=read",
    models: [],
    check: async (token: string) => {
      const { status } = await request(token, "/user").catch(() => ({ status: 0 }));
      if (status === 200) return;
      if (status === 401) throw new HttpError(400, "ai_key_refused", "GitHub refused this token. Check it.");
      throw new HttpError(502, "ai_unreachable", "GitHub could not be reached. Try again.");
    },
  },
};
export type TKeyHolder = keyof typeof KEY_HOLDERS;
/** Whether this names something a person can save an AI key for. */
export const isKeyHolder = (id: unknown): id is TKeyHolder => typeof id === "string" && Object.hasOwn(KEY_HOLDERS, id);

// Calls to GitHub

export const github = async ({ env, user }: Pick<TContext, "env" | "user">) => {
  const token = await authStub(env).aiKey(user.id, "github");
  if (!token) throw new ToolError("no GitHub token. The person can add one in Settings > Account > AI agent");
  const call = async (path: string, body?: object, method = body ? "POST" : "GET"): Promise<TJson> => {
    const response = await request(token, path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    const answer = (await response.json().catch(() => ({}))) as TJson;
    if (response.ok && !answer.errors) return answer;
    if (response.status === 401) throw new ToolError("GitHub refused the token. The person should replace it");
    const said = String(answer.errors?.[0]?.message ?? answer.message ?? "").slice(0, 300);
    throw new ToolError(
      `GitHub answered ${response.status}: ${said}${response.status === 403 || response.status === 404 ? ". The token may lack access to this repository, or the permission for this" : ""}`
    );
  };
  return { token, call, graphql: (query: string, variables: object) => call("/graphql", { query, variables }) };
};

/** The address of a repository, once it is known to be connected to a project of this person's. */
export const repositoryPath = async ({ stub, user, args }: TContext) => {
  const connected = (await stub.codeRepositories(user.id)) as TResult<string[]>;
  if (!connected.ok) throw new ToolError(connected.code);
  const wanted = String(args.repository).toLowerCase();
  const name = connected.value.find((one) => one.toLowerCase() === wanted);
  if (!name || !/^[\w.-]+\/[\w.-]+$/.test(name) || !isPlain(name))
    throw new ToolError(
      `repository not connected. Connected GitHub repositories: ${connected.value.join(", ") || "none; a project admin can connect one in Settings > Integrations"}`
    );
  return { name, path: `/repos/${name}` };
};

/** What the app knows of the pull requests this person may see (workspace/reviews.ts). */
const knownPullRequests = async ({ stub, user }: Pick<TContext, "stub" | "user">) => {
  const found = (await stub.listPullRequests(user.id)) as TResult<TJson>;
  if (!found.ok) throw new ToolError(found.code);
  return found.value.pull_requests as TJson[];
};

/** Whether it stays where it is put in an address: ".." would lead to another repository. */
const isPlain = (path: string) =>
  path.length <= 500 && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

const filePath = (value: unknown) => {
  const path = typeof value === "string" ? value : "";
  if (!isPlain(path))
    throw new ToolError(`'${path}' is not a file path. Give it from the root of the repository, such as src/app.ts`);
  return path;
};
const branchName = (value: unknown) => {
  if (!isPlain(String(value))) throw new ToolError(`'${String(value)}' is not a branch, tag or commit`);
  return String(value);
};
const inUrl = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const refQuery = (ref: unknown) => (ref ? `?ref=${encodeURIComponent(String(ref))}` : "");

const decode = (base64: string) => {
  const bytes = Uint8Array.from(atob(base64.replaceAll("\n", "")), (character) => character.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new ToolError("that is not a text file");
  }
};
const encode = (text: string) => {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const readFile = async (gh: Awaited<ReturnType<typeof github>>, repo: string, path: string, ref: unknown) => {
  const file = await gh.call(`${repo}/contents/${inUrl(path)}${refQuery(ref)}`);
  if (Array.isArray(file)) throw new ToolError("that is a folder; use list_code_files");
  if (file.type !== "file" || !file.content) {
    if (file.size === 0) return "";
    throw new ToolError("that file is too large to read, or not a file");
  }
  return decode(String(file.content));
};

/** The failed GitHub Actions jobs of a commit. GitHub lets only apps, not people's tokens, read other checks. */
const failedJobs = async (gh: Awaited<ReturnType<typeof github>>, repo: string, sha: string) => {
  const { workflow_runs: runs } = await gh.call(`${repo}/actions/runs?head_sha=${sha}&status=failure&per_page=10`);
  const jobs = await Promise.all(
    (runs as TJson[]).map((run) => gh.call(`${repo}/actions/runs/${run.id}/jobs?per_page=100`))
  );
  return jobs.flatMap((page) =>
    (page.jobs as TJson[])
      .filter((job) => job.conclusion === "failure")
      .map((job) => ({ check_id: job.id, name: job.name }))
  );
};

// Coding agents that work on GitHub

/** Each starts from an issue there, on the plan or key this person or their repository has with it. */
const CODING_AGENTS = {
  "GitHub Copilot": (text: string) => ({ body: text, assignees: ["copilot-swe-agent[bot]"] }),
  // Its GitHub Action acts on the words "@claude" in a new issue.
  "Claude Code": (text: string) => ({ body: `@claude ${text}` }),
};
type TCodingAgent = keyof typeof CODING_AGENTS;

/** Whether this person may give Copilot work here. GitHub would otherwise open the issue and leave it at that. */
const offersCopilot = async (gh: Awaited<ReturnType<typeof github>>, repo: string) => {
  const [owner, name] = repo.split("/");
  const { data } = await gh.graphql(
    "query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { suggestedActors(capabilities: [CAN_BE_ASSIGNED], first: 100) { nodes { login } } } }",
    { owner, name }
  );
  return (data.repository.suggestedActors.nodes as TJson[]).some(({ login }) => login === "copilot-swe-agent");
};

// Changing files

export type TChange = { path: string; content?: string; old_text?: string; new_text?: string; delete?: boolean };

/** The files after these changes, given how they are now. Edits to one file build on each other. */
export const applyChanges = async (changes: TChange[], current: (path: string) => Promise<string>) => {
  if (changes.length === 0 || changes.length > MAX_CHANGES)
    throw new ToolError(`give between 1 and ${MAX_CHANGES} changes`);
  const files = new Map<string, string | null>();
  for (const change of changes) {
    const path = filePath(change.path);
    if (/^\.github(\/|$)/i.test(path)) throw new ToolError("the agent may not change .github/; a person has to");
    if (change.delete === true) files.set(path, null);
    else if (typeof change.content === "string") files.set(path, change.content);
    else if (typeof change.old_text === "string" && typeof change.new_text === "string" && change.old_text) {
      // oxlint-disable-next-line no-await-in-loop -- a later edit may be to the same file
      const before = files.get(path) ?? (await current(path));
      const found = before.split(change.old_text).length - 1;
      if (found !== 1)
        throw new ToolError(`old_text must appear exactly once in ${path}, but appears ${found} times. Read it again`);
      files.set(
        path,
        before.replace(change.old_text, () => change.new_text!)
      );
    } else throw new ToolError(`${path}: give content, or old_text and new_text, or delete`);
  }
  return files;
};

const commit = async (
  gh: Awaited<ReturnType<typeof github>>,
  repo: { name: string; path: string },
  branch: string,
  head: string,
  message: string,
  files: Map<string, string | null>
) => {
  const [headline, ...body] = message.split("\n");
  // Refused by GitHub when the branch has moved on since `head`, so nobody's work is overwritten.
  const answer = await gh.graphql(
    "mutation ($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid url } } }",
    {
      input: {
        branch: { repositoryNameWithOwner: repo.name, branchName: branch },
        message: { headline: headline!.slice(0, 200), body: body.join("\n").trim() },
        expectedHeadOid: head,
        fileChanges: {
          additions: [...files].flatMap(([path, text]) => (text === null ? [] : [{ path, contents: encode(text) }])),
          deletions: [...files].flatMap(([path, text]) => (text === null ? [{ path }] : [])),
        },
      },
    }
  );
  return answer.data.createCommitOnBranch.commit as { oid: string; url: string };
};

const number = ({ args }: TContext) => {
  if (!Number.isInteger(args.number) || Number(args.number) < 1) throw new ToolError("number must be positive");
  return Number(args.number);
};

/** An open pull request whose own branch may be written to. */
const writable = async (gh: Awaited<ReturnType<typeof github>>, repo: { path: string }, context: TContext) => {
  const pr = await gh.call(`${repo.path}/pulls/${number(context)}`);
  if (pr.state !== "open") throw new ToolError("this pull request is not open");
  if (pr.head.repo?.full_name !== pr.base.repo.full_name)
    throw new ToolError("this pull request comes from a fork, which the agent does not write to");
  if (pr.head.ref === pr.base.repo.default_branch)
    throw new ToolError("this pull request's branch is the default branch, which the agent does not write to");
  return pr;
};

// The tools

const text = (description: string) => ({ type: "string", description });
const REPOSITORY = {
  workspace_slug: text("Workspace"),
  repository: text("A connected GitHub repository, as owner/name"),
};
const PULL_REQUEST = { ...REPOSITORY, number: { type: "integer", description: "The pull request's number" } };
const CHANGES = {
  type: "array",
  items: {
    type: "object",
    properties: {
      path: text("File path from the repository's root"),
      old_text: text("Text to replace. It must appear exactly once in the file"),
      new_text: text("What to put in its place"),
      content: text("The whole file, for a new file or a rewrite, instead of old_text and new_text"),
      delete: { type: "boolean", description: "Delete the file" },
    },
    required: ["path"],
  },
  description: "The changes, made together as one commit. Prefer old_text and new_text for existing files",
};

const tool = (
  name: string,
  description: string,
  properties: TMcpTool["properties"],
  required: string[],
  run: TMcpTool["run"]
): TMcpTool => ({ name, description, properties, required: ["workspace_slug", ...required], run });

export const CODE_TOOLS: TMcpTool[] = [
  tool(
    "list_pull_requests",
    "List the pull requests of the connected repositories, open ones first, with their checks, reviewers and work items.",
    { workspace_slug: REPOSITORY.workspace_slug },
    [],
    async ({ stub, user }) => {
      const rows = await knownPullRequests({ stub, user });
      return {
        pull_requests: rows.slice(0, 100).map((row) => ({
          repository: row.repository,
          number: Number(row.number),
          provider: row.provider,
          title: row.title,
          status: row.status,
          draft: row.draft,
          author: row.author,
          branch: row.head,
          checks: row.checks,
          reviewers: row.reviewers.map(({ name, state }: TJson) => ({ name, state })),
          work_items: row.work_item_keys,
        })),
      };
    }
  ),
  tool(
    "get_pull_request",
    "Get a GitHub pull request: its description, the changes to each file, reviews, comments, and check results.",
    PULL_REQUEST,
    ["repository", "number"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const at = `${repo.path}/pulls/${number(context)}`;
      const pr = await gh.call(at);
      const [files, reviews, comments, failed, known] = await Promise.all([
        gh.call(`${at}/files?per_page=100`),
        gh.call(`${at}/reviews?per_page=100`),
        gh.call(`${at}/comments?per_page=100`),
        // A token without the permission for these can still review the change.
        failedJobs(gh, repo.path, pr.head.sha).catch(() => null),
        knownPullRequests(context),
      ]);
      const seen = known.find((row) => row.url === pr.html_url);
      return {
        title: pr.title,
        description: pr.body,
        state: pr.merged ? "merged" : pr.state,
        draft: pr.draft,
        author: pr.user?.login,
        branch: pr.head.ref,
        base: pr.base.ref,
        can_merge: pr.mergeable,
        work_items: seen?.work_item_keys ?? [],
        checks: seen?.checks ?? [],
        failed_checks: failed ?? "unknown: the token lacks the Actions permission",
        reviews: (reviews as TJson[])
          .filter((one) => one.body || one.state !== "COMMENTED")
          .map((one) => ({ by: one.user?.login, state: one.state, text: one.body })),
        comments: (comments as TJson[]).map((one) => ({
          by: one.user?.login,
          path: one.path,
          line: one.line,
          text: one.body,
        })),
        files_changed: pr.changed_files,
        files: (files as TJson[]).map((file) => ({ path: file.filename, status: file.status, patch: file.patch })),
      };
    }
  ),
  tool(
    "get_check_log",
    "Get the end of a failed GitHub Actions check's log, to see why it failed.",
    { ...REPOSITORY, check_id: { type: "integer", description: "From failed_checks in get_pull_request" } },
    ["repository", "check_id"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      // The log is on another host, which must not be sent the token.
      const found = await request(gh.token, `${repo.path}/actions/jobs/${Number(context.args.check_id)}/logs`, {
        redirect: "manual",
      });
      const address = found.headers.get("location");
      if (!address?.startsWith("https://"))
        throw new ToolError("no log. It may not be a GitHub Actions check, or the token lacks the Actions permission");
      const log = await fetch(address);
      if (!log.ok) throw new ToolError("the log could not be read");
      return { log: (await log.text()).slice(-MAX_LOG_CHARS) };
    }
  ),
  tool(
    "list_code_files",
    "List the files of a connected repository, all of them or those in one folder.",
    {
      ...REPOSITORY,
      folder: text("Only files in this folder"),
      ref: text("Branch, tag or commit; the default branch"),
    },
    ["repository"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const { ref, folder } = context.args;
      const tree = await gh.call(`${repo.path}/git/trees/${encodeURIComponent(branchName(ref || "HEAD"))}?recursive=1`);
      const start = folder ? `${filePath(String(folder).replace(/\/$/, ""))}/` : "";
      const paths = (tree.tree as TJson[]).flatMap((one) =>
        one.type === "blob" && String(one.path).startsWith(start) ? [String(one.path)] : []
      );
      return { files: paths.slice(0, 1500), more: tree.truncated === true || paths.length > 1500 };
    }
  ),
  tool(
    "get_code_file",
    "Get the text of one file of a connected repository.",
    { ...REPOSITORY, path: text("File path from the root"), ref: text("Branch, tag or commit; the default branch") },
    ["repository", "path"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const path = filePath(context.args.path);
      return { path, text: await readFile(gh, repo.path, path, context.args.ref) };
    }
  ),
  tool(
    "list_code_matches",
    "Search the default branch of a connected repository for a word or phrase.",
    { ...REPOSITORY, query: text("Words to look for") },
    ["repository", "query"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      // In quotes, so that the words cannot add a search qualifier such as another repository.
      const words = String(context.args.query).replaceAll(/["\\]/g, " ").slice(0, 200);
      const found = await gh.call(`/search/code?per_page=50&q=${encodeURIComponent(`"${words}" repo:${repo.name}`)}`);
      return { files: (found.items as TJson[]).map((one) => one.path) };
    }
  ),
  tool(
    "create_pull_request",
    "Write code: commit changes to a new branch and open a pull request for it. Read the files you change first.",
    {
      ...REPOSITORY,
      branch: text("A short name for the new branch, such as web-42-empty-cart"),
      title: text("Title. Name the work item's key in it, such as 'WEB-42: Show an empty cart'"),
      description: text("What changed and why, in Markdown"),
      changes: CHANGES,
      base: text("Branch to merge into; the default branch when left out"),
    },
    ["repository", "branch", "title", "description", "changes"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const { args } = context;
      const name = String(args.branch)
        .replaceAll(/[^\w-]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .slice(0, 80);
      if (!name) throw new ToolError("branch needs a name");
      const base = branchName(args.base || (await gh.call(repo.path)).default_branch);
      const head = String((await gh.call(`${repo.path}/git/ref/heads/${inUrl(base)}`)).object.sha);
      // Before the branch is made, so that a wrong edit leaves nothing behind.
      const files = await applyChanges(args.changes as TChange[], (path) => readFile(gh, repo.path, path, head));
      const branch = `incursion/${name}`;
      await gh.call(`${repo.path}/git/refs`, { ref: `refs/heads/${branch}`, sha: head });
      await commit(gh, repo, branch, head, String(args.title), files);
      const pr = await gh.call(`${repo.path}/pulls`, {
        title: String(args.title).slice(0, 250),
        body: String(args.description),
        head: branch,
        base,
      });
      return { number: pr.number, url: pr.html_url, branch };
    }
  ),
  tool(
    "update_pull_request_code",
    "Commit changes to an open pull request's branch, such as a fix for a failed check or a reviewer's request.",
    { ...PULL_REQUEST, message: text("Commit message"), changes: CHANGES },
    ["repository", "number", "message", "changes"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const pr = await writable(gh, repo, context);
      const files = await applyChanges(context.args.changes as TChange[], (path) =>
        readFile(gh, repo.path, path, pr.head.sha)
      );
      return { commit: await commit(gh, repo, pr.head.ref, pr.head.sha, String(context.args.message), files) };
    }
  ),
  tool(
    "update_pull_request",
    "Move a pull request along: mark a draft ready for review, ask people to review it, bring its branch up to date with its base, or merge it once everything GitHub requires has passed.",
    {
      ...PULL_REQUEST,
      ready: { type: "boolean", description: "Mark the draft ready for review" },
      reviewers: { type: "array", items: { type: "string" }, description: "GitHub usernames to ask for a review" },
      update_branch: { type: "boolean", description: "Merge the base branch into it" },
      merge_when_ready: {
        type: "boolean",
        description: "Turn on GitHub's auto-merge. Only when the person asked for it",
      },
    },
    ["repository", "number"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const { ready, reviewers, update_branch, merge_when_ready } = context.args;
      const pr = await writable(gh, repo, context);
      const at = `${repo.path}/pulls/${pr.number}`;
      const done: string[] = [];
      if (update_branch === true) {
        await gh.call(`${at}/update-branch`, { expected_head_sha: pr.head.sha }, "PUT");
        done.push("brought up to date");
      }
      if (ready === true && pr.draft) {
        await gh.graphql(
          "mutation ($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }",
          { id: pr.node_id }
        );
        done.push("marked ready for review");
      }
      if (Array.isArray(reviewers) && reviewers.length > 0) {
        await gh.call(`${at}/requested_reviewers`, { reviewers });
        done.push("reviewers asked");
      }
      if (merge_when_ready === true) {
        await gh.graphql(
          "mutation ($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }",
          { id: pr.node_id }
        );
        done.push("merges once ready");
      }
      return { done };
    }
  ),
  tool(
    "create_pull_request_review",
    "Post a review comment on a pull request on GitHub. It neither approves nor blocks it: that stays with people.",
    { ...PULL_REQUEST, body: text("The review, in Markdown") },
    ["repository", "number", "body"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const review = await gh.call(`${repo.path}/pulls/${number(context)}/reviews`, {
        event: "COMMENT",
        body: String(context.args.body),
      });
      return { url: review.html_url };
    }
  ),
  tool(
    "create_coding_task",
    "Hand code to another coding agent, only when the person asks for that agent. It opens a GitHub issue, from which the other agent works and opens its own pull request. Everyone who can see the repository can read the issue.",
    {
      ...REPOSITORY,
      agent: { type: "string", enum: Object.keys(CODING_AGENTS), description: "Who writes the code" },
      title: text("Title. Name the work item's key in it, such as 'WEB-42: Show an empty cart'"),
      instructions: text(
        "What to do, in Markdown, for an agent that cannot see this workspace: what is wanted, how to tell it is done, and the files you found. Ask it to name the work item's key in its pull request's title. Leave out names of people and customers"
      ),
    },
    ["repository", "agent", "title", "instructions"],
    async (context) => {
      const { agent, title, instructions } = context.args;
      if (!Object.hasOwn(CODING_AGENTS, String(agent)))
        throw new ToolError(`agent must be one of: ${Object.keys(CODING_AGENTS).join(", ")}`);
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      if (agent === "GitHub Copilot" && !(await offersCopilot(gh, repo.name)))
        throw new ToolError(
          "GitHub does not offer Copilot for this repository. It needs a paid Copilot plan with its cloud agent turned on, and a token that can read and write Actions, Contents, Issues and Pull requests"
        );
      const issue = await gh.call(`${repo.path}/issues`, {
        title: String(title).slice(0, 250),
        ...CODING_AGENTS[agent as TCodingAgent](String(instructions)),
      });
      return {
        number: issue.number,
        url: issue.html_url,
        next:
          agent === "Claude Code"
            ? "It answers on the issue only if the repository has the Claude Code GitHub Action, set to run on new issues. Say so, and that get_coding_task shows its answer."
            : "It opens a draft pull request when it starts. get_coding_task shows it.",
      };
    }
  ),
  tool(
    "get_coding_task",
    "See how far another coding agent is with a task: the GitHub issue, what was written on it, and its pull requests.",
    { ...REPOSITORY, number: { type: "integer", description: "The issue's number" } },
    ["repository", "number"],
    async (context) => {
      const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
      const at = `${repo.path}/issues/${number(context)}`;
      const [issue, comments, events] = await Promise.all([
        gh.call(at),
        gh.call(`${at}/comments?per_page=100`),
        gh.call(`${at}/timeline?per_page=100`),
      ]);
      return {
        title: issue.title,
        state: issue.state,
        assignees: (issue.assignees as TJson[]).map(({ login }) => login),
        comments: (comments as TJson[]).map((one) => ({ by: one.user?.login, text: one.body })),
        // Other issues that mention this one are in the timeline too.
        pull_requests: (events as TJson[])
          .filter((one) => one.event === "cross-referenced" && one.source?.issue?.pull_request)
          .map(({ source: { issue: pr } }) => ({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            url: pr.html_url,
          })),
      };
    }
  ),
];
