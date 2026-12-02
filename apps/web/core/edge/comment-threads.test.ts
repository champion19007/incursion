/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { handleEdgeRequest, toEdgeRequest } from "./adapter";
import type { TEdgeContext } from "./router";
import { createTestEdge } from "./test-utils";

const call = async (context: TEdgeContext, method: string, url: string, body?: unknown) => {
  const [status, data] = await handleEdgeRequest(
    toEdgeRequest({ method, url, data: body === undefined ? undefined : JSON.stringify(body), params: undefined }),
    context
  );
  return { status, data: data as Record<string, unknown> & unknown[] };
};

describe("threaded comment replies on edge", () => {
  it("saves parent_id on replies and promotes replies when the parent comment is deleted", async () => {
    const { context } = await createTestEdge();
    const project = await call(context, "POST", "/api/workspaces/acme/projects/", { name: "Core", identifier: "COR" });
    const pid = String(project.data.id);
    const issue = await call(context, "POST", `/api/workspaces/acme/projects/${pid}/issues/`, { name: "Parent" });
    const issueId = String(issue.data.id);
    const commentsUrl = `/api/workspaces/acme/projects/${pid}/issues/${issueId}/comments`;

    const root = await call(context, "POST", commentsUrl, { comment_html: "<p>Root thought</p>" });
    expect(root.data.parent_id).toBeNull();
    const rootId = String(root.data.id);

    const reply = await call(context, "POST", commentsUrl, { comment_html: "<p>Reply</p>", parent_id: rootId });
    expect(reply.data.parent_id).toBe(rootId);
    const replyId = String(reply.data.id);

    const historyBefore = await call(
      context,
      "GET",
      `/api/workspaces/acme/projects/${pid}/issues/${issueId}/history/?activity_type=issue-comment`
    );
    const byId = new Map(
      (historyBefore.data as unknown as { id: string; parent_id?: string | null }[]).map((c) => [c.id, c])
    );
    expect(byId.get(replyId)?.parent_id).toBe(rootId);

    await call(context, "DELETE", `${commentsUrl}/${rootId}/`);
    const historyAfter = await call(
      context,
      "GET",
      `/api/workspaces/acme/projects/${pid}/issues/${issueId}/history/?activity_type=issue-comment`
    );
    const remaining = historyAfter.data as unknown as { id: string; parent_id?: string | null }[];
    expect(remaining.map((c) => c.id)).toEqual([replyId]);
    expect(remaining[0]!.parent_id).toBeNull();
  });
});
