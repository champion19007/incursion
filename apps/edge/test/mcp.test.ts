// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
/* oxlint-disable no-await-in-loop -- test steps run sequentially */

// Tests for the Model Context Protocol (MCP) server endpoints (/api/v1/mcp).

import { describe, expect, it } from "vitest";
import { ROLE } from "../src/workspace/permissions";
import { addMember, call, callJson, createWorkspace, signup, type TTestUser } from "./helpers";

type TToken = { id: string; label: string; token?: string };

const makeToken = async (user: TTestUser, label = "MCP Token") => {
  const res = await callJson<TToken>("/api/users/api-tokens/", {
    token: user.token,
    body: { label, description: "Automated MCP tests", expired_at: null },
  });
  expect(res.status).toBe(201);
  return res.body.token!;
};

type TMcpRpcResponse<T = unknown> = {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: T;
  error?: { code: number; message: string };
};

type TToolCallResult = {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
};

const parseToolContent = <T>(res: TMcpRpcResponse<TToolCallResult>): T => {
  expect(res.result?.isError).toBe(false);
  const text = res.result?.content?.[0]?.text;
  expect(text).toBeDefined();
  return JSON.parse(text!) as T;
};

describe("Model Context Protocol (MCP) server", () => {
  it("serves server info and tool catalog over GET /api/v1/mcp", async () => {
    const owner = await signup("owner");
    const apiToken = await makeToken(owner);

    const res = await callJson<{ serverInfo: { name: string }; tools: Array<{ name: string }> }>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
    });
    expect(res.status).toBe(200);
    expect(res.body.serverInfo.name).toBe("qwertyqas-mcp");
    expect(res.body.tools.length).toBeGreaterThan(10);
    expect(res.body.tools.some((t) => t.name === "create_work_item")).toBe(true);
  });

  it("handles standard MCP lifecycle: initialize, ping, tools/list, and batch requests", async () => {
    const owner = await signup("owner");
    const apiToken = await makeToken(owner);

    // initialize
    const initRes = await callJson<TMcpRpcResponse<{ serverInfo: { name: string }; protocolVersion: string }>>(
      "/api/v1/mcp",
      {
        token: apiToken,
        origin: null,
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05" },
        },
      }
    );
    expect(initRes.status).toBe(200);
    expect(initRes.body.result?.protocolVersion).toBe("2024-11-05");
    expect(initRes.body.result?.serverInfo.name).toBe("qwertyqas-mcp");

    // ping
    const pingRes = await callJson<TMcpRpcResponse<Record<string, never>>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: { jsonrpc: "2.0", id: 2, method: "ping" },
    });
    expect(pingRes.status).toBe(200);
    expect(pingRes.body.result).toEqual({});

    // tools/list
    const toolsRes = await callJson<TMcpRpcResponse<{ tools: Array<{ name: string }> }>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: { jsonrpc: "2.0", id: 3, method: "tools/list" },
    });
    expect(toolsRes.status).toBe(200);
    expect(toolsRes.body.result?.tools.some((t) => t.name === "list_work_items")).toBe(true);

    // batch request
    const batchRes = await callJson<Array<TMcpRpcResponse>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: [
        { jsonrpc: "2.0", id: 10, method: "ping" },
        { jsonrpc: "2.0", id: 11, method: "ping" },
      ],
    });
    expect(batchRes.status).toBe(200);
    expect(Array.isArray(batchRes.body)).toBe(true);
    expect(batchRes.body).toHaveLength(2);
    expect(batchRes.body[0]?.id).toBe(10);
    expect(batchRes.body[1]?.id).toBe(11);
  });

  it("executes project and work item tools end-to-end via tools/call", async () => {
    const owner = await signup("owner");
    const workspace = await createWorkspace(owner, "mcp-ws");
    const apiToken = await makeToken(owner);

    // 1. list_workspaces
    const wsCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 100,
        method: "tools/call",
        params: { name: "list_workspaces", arguments: {} },
      },
    });
    const wsData = parseToolContent<{ workspaces: Array<{ slug: string }> }>(wsCall.body);
    expect(wsData.workspaces.some((w) => w.slug === workspace.slug)).toBe(true);

    // 2. create_project
    const createProjCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: {
          name: "create_project",
          arguments: {
            workspace_slug: workspace.slug,
            name: "Agent Tasks",
            identifier: "AGT",
            description: "Projects managed by AI agents",
          },
        },
      },
    });
    const projData = parseToolContent<{ id: string; identifier: string; name: string }>(createProjCall.body);
    expect(projData.identifier).toBe("AGT");
    expect(projData.name).toBe("Agent Tasks");
    const projectId = projData.id;

    // 3. get_project by identifier
    const getProjCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: {
          name: "get_project",
          arguments: { workspace_slug: workspace.slug, project_id: "AGT" },
        },
      },
    });
    const getProjData = parseToolContent<{ id: string }>(getProjCall.body);
    expect(getProjData.id).toBe(projectId);

    // 4. list_states
    const statesCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 103,
        method: "tools/call",
        params: {
          name: "list_states",
          arguments: { workspace_slug: workspace.slug, project_id: "AGT" },
        },
      },
    });
    const statesData = parseToolContent<Array<{ id: string; name: string }>>(statesCall.body);
    expect(statesData.length).toBeGreaterThan(0);

    // 5. create_work_item
    const createItemCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: {
          name: "create_work_item",
          arguments: {
            workspace_slug: workspace.slug,
            project_id: "AGT",
            name: "Write automated tests",
            priority: "high",
            description: "Cover all MCP tools",
          },
        },
      },
    });
    const itemData = parseToolContent<{ id: string; name: string; sequence_id: number; priority: string }>(
      createItemCall.body
    );
    expect(itemData.name).toBe("Write automated tests");
    expect(itemData.sequence_id).toBe(1);
    expect(itemData.priority).toBe("high");
    const itemId = itemData.id;

    // 6. get_work_item by sequence number (1)
    const getItemCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 105,
        method: "tools/call",
        params: {
          name: "get_work_item",
          arguments: { workspace_slug: workspace.slug, project_id: "AGT", work_item_id: "1" },
        },
      },
    });
    const getItemData = parseToolContent<{ id: string; sequence_id: number }>(getItemCall.body);
    expect(getItemData.id).toBe(itemId);
    expect(getItemData.sequence_id).toBe(1);

    // 7. update_work_item
    const updateItemCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 106,
        method: "tools/call",
        params: {
          name: "update_work_item",
          arguments: {
            workspace_slug: workspace.slug,
            project_id: "AGT",
            work_item_id: "1",
            priority: "urgent",
          },
        },
      },
    });
    const updateItemData = parseToolContent<{ priority: string }>(updateItemCall.body);
    expect(updateItemData.priority).toBe("urgent");

    // 8. create_comment
    const commentCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 107,
        method: "tools/call",
        params: {
          name: "create_comment",
          arguments: {
            workspace_slug: workspace.slug,
            project_id: "AGT",
            work_item_id: "1",
            comment: "Agent progress update: done.",
          },
        },
      },
    });
    const commentData = parseToolContent<{ id: string; body_html: string }>(commentCall.body);
    expect(commentData.body_html).toContain("Agent progress update: done.");

    // 9. list_comments
    const listCommentsCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 108,
        method: "tools/call",
        params: {
          name: "list_comments",
          arguments: { workspace_slug: workspace.slug, project_id: "AGT", work_item_id: "1" },
        },
      },
    });
    const commentsList = parseToolContent<Array<{ id: string }>>(listCommentsCall.body);
    expect(commentsList.some((c) => c.id === commentData.id)).toBe(true);

    // 10. delete_work_item
    const delCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: apiToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 109,
        method: "tools/call",
        params: {
          name: "delete_work_item",
          arguments: { workspace_slug: workspace.slug, project_id: "AGT", work_item_id: "1" },
        },
      },
    });
    expect(delCall.body.result?.isError).toBe(false);
  });

  it("handles errors and permissions gracefully in tools/call without crashing JSON-RPC", async () => {
    const owner = await signup("owner");
    const guest = await signup("guest");
    const workspace = await createWorkspace(owner, "perm-ws");
    await addMember(workspace.slug, owner, guest, ROLE.GUEST);

    const guestToken = await makeToken(guest, "Guest Token");

    // Guest attempts create_project -> returns isError: true with error message
    const guestCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: guestToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 200,
        method: "tools/call",
        params: {
          name: "create_project",
          arguments: { workspace_slug: workspace.slug, name: "Disallowed", identifier: "FAIL" },
        },
      },
    });
    expect(guestCall.status).toBe(200);
    expect(guestCall.body.result?.isError).toBe(true);
    expect(guestCall.body.result?.content[0]?.text).toContain("member_required");

    // Call unknown tool -> returns isError: true
    const unknownToolCall = await callJson<TMcpRpcResponse<TToolCallResult>>("/api/v1/mcp", {
      token: guestToken,
      origin: null,
      body: {
        jsonrpc: "2.0",
        id: 201,
        method: "tools/call",
        params: { name: "non_existent_tool", arguments: {} },
      },
    });
    expect(unknownToolCall.status).toBe(200);
    expect(unknownToolCall.body.result?.isError).toBe(true);
    expect(unknownToolCall.body.result?.content[0]?.text).toContain("unknown_tool");

    // Call unknown method -> JSON-RPC error -32601
    const unknownMethodCall = await callJson<TMcpRpcResponse>("/api/v1/mcp", {
      token: guestToken,
      origin: null,
      body: { jsonrpc: "2.0", id: 202, method: "non_existent_method" },
    });
    expect(unknownMethodCall.status).toBe(200);
    expect(unknownMethodCall.body.error?.code).toBe(-32601);

    // Call without authentication -> 401
    const unauthCall = await call("/api/v1/mcp", { origin: null });
    expect(unauthCall.status).toBe(401);
  });
});
