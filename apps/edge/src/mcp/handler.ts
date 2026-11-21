// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Model Context Protocol (MCP) JSON-RPC 2.0 handler.

import type { TUser } from "../auth/auth-do";
import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import { normaliseSlug } from "../http";
import type { TResult } from "../sql";
import { normalizeCommentFields, normalizeWorkItemFields } from "../workspace/rest";
import { MCP_TOOLS } from "./tools";

export type TMcpRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

/** Calls in one batch request: each wakes Durable Objects, which the free plan counts per day. */
export const MAX_MCP_BATCH = 20;

export type TMcpResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

const unwrap = <T>(result: TResult<T>): T => {
  if (!result.ok) throw new Error(result.code);
  return result.value;
};

const executeTool = async (env: Env, user: TUser, name: string, args: Record<string, unknown>): Promise<unknown> => {
  switch (name) {
    case "list_workspaces": {
      const workspaces = await authStub(env).listWorkspaces(user.id);
      return { workspaces };
    }

    case "get_workspace": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.info(user.id));
    }

    case "list_projects": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListProjects(user.id));
    }

    case "get_project": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restGetProject(user.id, String(args.project_id)));
    }

    case "create_project": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const id = crypto.randomUUID();
      const fields = {
        name: String(args.name),
        identifier: String(args.identifier).toUpperCase(),
        description: args.description ? String(args.description) : "",
        network: 2,
      };
      return unwrap(await stub.restSubmitOp(user.id, "project", "create", id, fields));
    }

    case "list_work_items": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const filters: Record<string, string> = {};
      if (args.state_id) filters.state_id = String(args.state_id);
      if (args.priority) filters.priority = String(args.priority);
      if (args.cycle_id) filters.cycle_id = String(args.cycle_id);
      if (args.assignee_id) filters.assignee_id = String(args.assignee_id);
      if (args.search) filters.search = String(args.search);
      return unwrap(await stub.restListWorkItems(user.id, String(args.project_id), filters));
    }

    case "get_work_item": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restGetWorkItem(user.id, String(args.project_id), String(args.work_item_id)));
    }

    case "create_work_item": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const pid = await stub.resolveProjectId(String(args.project_id));
      if (!pid) throw new Error("project_not_found");
      const fields = normalizeWorkItemFields(args, pid);
      const id = crypto.randomUUID();
      return unwrap(await stub.restSubmitOp(user.id, "work_item", "create", id, fields));
    }

    case "update_work_item": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const pid = await stub.resolveProjectId(String(args.project_id));
      if (!pid) throw new Error("project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, String(args.work_item_id));
      if (!itemId) throw new Error("work_item_not_found");
      const fields = normalizeWorkItemFields(args, pid);
      delete fields.project_id;
      return unwrap(await stub.restSubmitOp(user.id, "work_item", "update", itemId, fields));
    }

    case "delete_work_item": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const pid = await stub.resolveProjectId(String(args.project_id));
      if (!pid) throw new Error("project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, String(args.work_item_id));
      if (!itemId) throw new Error("work_item_not_found");
      return unwrap(await stub.restSubmitOp(user.id, "work_item", "delete", itemId, {}));
    }

    case "list_comments": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListComments(user.id, String(args.project_id), String(args.work_item_id)));
    }

    case "create_comment": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      const pid = await stub.resolveProjectId(String(args.project_id));
      if (!pid) throw new Error("project_not_found");
      const itemId = await stub.resolveWorkItemId(pid, String(args.work_item_id));
      if (!itemId) throw new Error("work_item_not_found");
      const fields = normalizeCommentFields(args, itemId);
      const id = crypto.randomUUID();
      return unwrap(await stub.restSubmitOp(user.id, "comment", "create", id, fields));
    }

    case "list_states": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListStates(user.id, String(args.project_id)));
    }

    case "list_labels": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListLabels(user.id, String(args.project_id)));
    }

    case "list_cycles": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListCycles(user.id, String(args.project_id)));
    }

    case "list_modules": {
      const slug = normaliseSlug(args.workspace_slug);
      const workspace = await authStub(env).resolveWorkspace(slug);
      if (!workspace) throw new Error("workspace_not_found");
      const stub = workspaceStub(env, workspace.id);
      return unwrap(await stub.restListModules(user.id, String(args.project_id)));
    }

    default:
      throw new Error(`unknown_tool: ${name}`);
  }
};

export const handleMcpMessage = async (env: Env, user: TUser, request: TMcpRequest): Promise<TMcpResponse | null> => {
  const id = request.id ?? null;

  if (request.jsonrpc !== "2.0") {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request: expected jsonrpc 2.0" } };
  }

  switch (request.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "qwertyqas-mcp", version: "1.0.0" },
        },
      };

    case "notifications/initialized":
      return null;

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      };

    case "tools/call": {
      const toolName = String(request.params?.name ?? "");
      const toolArgs = (request.params?.arguments as Record<string, unknown>) ?? {};
      try {
        const output = await executeTool(env, user, toolName, toolArgs);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
            isError: false,
          },
        };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: `Error: ${msg}` }],
            isError: true,
          },
        };
      }
    }

    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${request.method}` } };
  }
};
