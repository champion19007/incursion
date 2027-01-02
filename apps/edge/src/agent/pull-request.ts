// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Reviewing a GitHub pull request on the Reviews page: its files, what was said, a review and the merge.
// Everything is done with the reader's own GitHub token, so GitHub decides what they may do, and only in
// repositories connected to a project of theirs (code.ts). Nothing read here is kept.

import { authStub } from "../auth/stub";
import { HttpError } from "../http";
import { ToolError } from "../mcp/tools";
import { unwrap } from "../routes/caller";
import { renderMarkdown } from "../workspace/reviews";
import { github, repositoryPath, type TContext } from "./code";

type TJson = Record<string, any>;
type TReader = Pick<TContext, "env" | "user" | "stub">;

const PER_PAGE = 100;
/** Files shown here; a larger change is better read on GitHub, which the page links to. */
const MAX_FILE_PAGES = 3;
const MAX_BODY = 20_000;
const VERDICTS: Record<string, string> = { approve: "APPROVE", changes: "REQUEST_CHANGES", comment: "COMMENT" };
const METHODS = ["squash", "merge", "rebase"] as const;
const ALLOWED = { squash: "allow_squash_merge", merge: "allow_merge_commit", rebase: "allow_rebase_merge" } as const;

/** Runs `use` on a pull request this person may see, and turns GitHub's refusals into ours. */
const onGitHub = async <T>(
  { env, user, stub }: TReader,
  id: string,
  use: (gh: Awaited<ReturnType<typeof github>>, repo: string, at: string) => Promise<T>
): Promise<T> => {
  const row = unwrap(await stub.pullRequest(user.id, id)) as TJson;
  if (row.provider !== "github") throw new HttpError(400, "not_on_github");
  if (!(await authStub(env).aiKey(user.id, "github")))
    throw new HttpError(409, "github_token_required", "Connect your GitHub account first.");
  const context: TContext = { env, user, stub, args: { repository: row.repository } };
  try {
    const [gh, repo] = await Promise.all([github(context), repositoryPath(context)]);
    return await use(gh, repo.path, `${repo.path}/pulls/${Number(row.number)}`);
  } catch (error) {
    if (error instanceof ToolError) throw new HttpError(422, "github_refused", `${error.message}.`);
    throw error;
  }
};

/** The commit the reader was looking at, so that nothing is approved or merged unseen. */
const seenCommit = (value: unknown) => {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/.test(value)) throw new HttpError(400, "invalid_commit");
  return value;
};

/** The files, the conversation, and whether and how it can be merged. */
export const readPullRequest = (reader: TReader, id: string) =>
  onGitHub(reader, id, async (gh, repo, at) => {
    const pr = await gh.call(at);
    const pages = Math.min(MAX_FILE_PAGES, Math.ceil(Number(pr.changed_files) / PER_PAGE));
    const [files, reviews, comments, settings, me] = await Promise.all([
      Promise.all(
        Array.from({ length: pages }, (_, page) => gh.call(`${at}/files?per_page=${PER_PAGE}&page=${page + 1}`))
      ),
      gh.call(`${at}/reviews?per_page=${PER_PAGE}`),
      gh.call(`${at.replace("/pulls/", "/issues/")}/comments?per_page=${PER_PAGE}`),
      gh.call(repo),
      gh.call("/user"),
    ]);
    const said = (one: TJson, state: string, when: unknown) => ({
      id: `${state}-${one.id}`,
      by: String(one.user?.login ?? ""),
      avatar: String(one.user?.avatar_url ?? ""),
      state,
      at: String(when ?? ""),
      html: renderMarkdown(String(one.body ?? "").slice(0, MAX_BODY)),
    });
    return {
      commit: String(pr.head.sha),
      status: pr.merged ? "merged" : String(pr.state),
      draft: pr.draft === true,
      is_mine: me.login === pr.user?.login,
      files: (files as TJson[][]).flat().map((file) => ({
        path: String(file.filename),
        previous_path: file.previous_filename ? String(file.previous_filename) : null,
        status: String(file.status),
        additions: Number(file.additions),
        deletions: Number(file.deletions),
        /** Changes whenever the file does. */
        version: String(file.sha),
        /** Null for pictures and very large changes, which GitHub leaves out. */
        patch: typeof file.patch === "string" ? file.patch : null,
      })),
      file_count: Number(pr.changed_files),
      merge: {
        /** clean, unstable, behind, blocked, dirty, draft or unknown, in GitHub's words. */
        state: String(pr.mergeable_state ?? "unknown"),
        allowed: settings.permissions?.push === true,
        methods: METHODS.filter((method) => settings[ALLOWED[method]] !== false),
      },
      activity: [
        ...(reviews as TJson[])
          .filter((one) => one.state !== "PENDING" && (one.body || one.state !== "COMMENTED"))
          .map((one) => said(one, String(one.state).toLowerCase(), one.submitted_at)),
        ...(comments as TJson[]).map((one) => said(one, "commented", one.created_at)),
      ].toSorted((a, b) => a.at.localeCompare(b.at)),
    };
  });

/** Approves, asks for changes or comments, on the commit the reader saw. */
export const reviewPullRequest = (reader: TReader, id: string, input: TJson) => {
  const event = typeof input.verdict === "string" && Object.hasOwn(VERDICTS, input.verdict) && VERDICTS[input.verdict];
  if (!event) throw new HttpError(400, "invalid_verdict");
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (body.length > MAX_BODY) throw new HttpError(400, "comment_too_long", "That comment is too long.");
  if (!body && event !== "APPROVE") throw new HttpError(400, "comment_required", "Write a comment first.");
  const commit = seenCommit(input.commit);
  return onGitHub(reader, id, async (gh, _repo, at) => {
    await gh.call(`${at}/reviews`, { event, body, commit_id: commit });
  });
};

/** Merges it, only as the reader saw it: GitHub refuses when someone has pushed since. */
export const mergePullRequest = (reader: TReader, id: string, input: TJson) => {
  const method = METHODS.find((one) => one === input.method);
  if (!method) throw new HttpError(400, "invalid_method");
  const sha = seenCommit(input.commit);
  return onGitHub(reader, id, async (gh, _repo, at) => {
    await gh.call(`${at}/merge`, { merge_method: method, sha }, "PUT");
  });
};
