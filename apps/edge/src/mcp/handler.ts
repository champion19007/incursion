// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Model Context Protocol (MCP) over Streamable HTTP. Two eras of clients are answered on one
// address, as the specification describes for a "dual-era" server:
// - 2026-07-28: every request names its version in `_meta`, there is no handshake;
// - earlier versions: `initialize` first, then plain requests.
// No session is kept for either: each request is authenticated and answered by itself.

import type { TUser } from "../auth/auth-do";
import { authStub, workspaceStub } from "../auth/stub";
import type { Env } from "../env";
import { HttpError, json, normaliseSlug, readJson } from "../http";
import { Rejection } from "../workspace/sync/rows";
import { MCP_TOOLS, ToolError, type TMcpTool } from "./tools";

type TRequest = { jsonrpc?: unknown; id?: string | number | null; method?: unknown; params?: Record<string, unknown> };
type TContext = {
  env: Env;
  user: TUser;
  readOnly: boolean;
  headers: Headers;
  /** Refuses a workspace whose access rules shut the caller out (src/pro.ts). */
  checkAccess: (slug: string) => Promise<void>;
};

/** Calls in one batch request: each wakes Durable Objects, which the free plan counts per day. */
export const MAX_MCP_BATCH = 20;

const MODERN = "2026-07-28";
/** Newest first; `initialize` with one of these gets it back, anything else gets the newest. */
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const VERSIONS = [MODERN, ...LEGACY];

/** Who we are, with the logo AI tools show beside our name. */
const serverInfo = ({ APP_ORIGIN }: Pick<Env, "APP_ORIGIN">) => ({
  name: "incursion-mcp",
  title: "Incursion",
  version: "2.0.0",
  websiteUrl: new URL(APP_ORIGIN).origin,
  icons: [{ src: new URL("/qwertyqas-icon-512.png", APP_ORIGIN).href, mimeType: "image/png", sizes: ["512x512"] }],
});
const META = "io.modelcontextprotocol";
const INSTRUCTIONS =
  "Incursion project management. Start with list_workspaces, then list_projects. Projects are named by id or identifier ('WEB') and work items by id or key ('WEB-42'). Use list_work_items to search or filter, with assignee_id 'me' for the person's own work. Look up state, label, cycle, module and user ids with the list tools before setting them. Lists return next_cursor when there is more. Every call runs with the person's own permissions.";
/** Tools change only with a release, and are the same for everyone. */
const CACHE = { ttlMs: 3_600_000, cacheScope: "public" };

/** Whether a tool only reads. Their names all start with list_ or get_. */
export const isRead = (tool: Pick<TMcpTool, "name">) => /^(list|get)_/.test(tool.name);

/** A tool as MCP apps see it in the list. */
export const listed = (tool: TMcpTool) => {
  const title = tool.name.replaceAll("_", " ");
  return {
    name: tool.name,
    title: title[0]!.toUpperCase() + title.slice(1),
    description: tool.description,
    inputSchema: {
      type: "object",
      properties: tool.properties,
      ...(tool.required.length > 0 ? { required: tool.required } : {}),
      additionalProperties: false,
    },
    // Clients use these to decide when to ask first. Updates count as destructive in the
    // specification's sense: they replace what was there.
    annotations: {
      readOnlyHint: isRead(tool),
      destructiveHint: /^(update|delete)_/.test(tool.name),
      openWorldHint: false,
    },
  };
};

/** What to do about the refusals a model can put right itself. */
const HINTS: Record<string, string> = {
  workspace_not_found: "Use a slug from list_workspaces.",
  invalid_slug: "Use a slug from list_workspaces.",
  not_a_member: "This person is not in that workspace; use one from list_workspaces.",
  project_not_found: "Use an id or identifier from list_projects.",
  project_access_denied: "This person is not a member of that project.",
  work_item_not_found: "Use a key such as 'WEB-42' or an id from list_work_items.",
  project_id_required_with_number: "Give project_id too, or use the full key such as 'WEB-42'.",
  page_not_found: "Use an id from list_pages.",
  page_read_only: "This person may read this doc but not change it, or it is locked or archived.",
  intake_disabled: "Intake is turned off in this project; use create_work_item.",
  intake_item_not_found: "This work item was not filed through intake; use update_work_item.",
  agile_item_changed: "Someone changed it at the same moment; try again.",
  member_required: "Guests cannot do this.",
  project_admin_required: "Only a project admin can do this.",
};

const TYPES: Record<string, (value: unknown) => boolean> = {
  string: (value) => typeof value === "string",
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === "boolean",
  array: Array.isArray,
  null: (value) => value === null,
};

/** Checks arguments against the tool's own schema and puts the person's id where they wrote "me". */
const checkedArgs = (tool: TMcpTool, input: unknown, user: TUser) => {
  if (input !== undefined && (typeof input !== "object" || input === null || Array.isArray(input)))
    throw new ToolError("arguments must be an object");
  const args: Record<string, unknown> = {};
  for (const [name, given] of Object.entries(input ?? {})) {
    if (given === undefined) continue;
    if (!Object.hasOwn(tool.properties, name))
      throw new ToolError(
        `unknown argument '${name}'. This tool takes: ${Object.keys(tool.properties).join(", ") || "nothing"}`
      );
    const property = tool.properties[name]!;
    const types = [property.type].flat();
    // Work item numbers often arrive as numbers.
    const value = typeof given === "number" && types.includes("string") ? String(given) : given;
    if (!types.some((type) => TYPES[type]!(value)))
      throw new ToolError(
        `'${name}' must be ${types.map((type) => (type === "array" ? `a list of ${property.items!.type}s` : type)).join(" or ")}`
      );
    const { items } = property;
    if (items && Array.isArray(value) && !value.every((one) => typeof one === items.type && one !== null))
      throw new ToolError(`'${name}' must be a list of ${items.type}s`);
    if (property.enum && !property.enum.includes(String(value)))
      throw new ToolError(`'${name}' must be one of: ${property.enum.join(", ")}`);
    const person = /(^created_by|_ids?)$/.test(name);
    args[name] = !person
      ? value
      : Array.isArray(value)
        ? value.map((one) => (one === "me" ? user.id : one))
        : value === "me"
          ? user.id
          : value;
  }
  const missing = tool.required.filter((name) => args[name] === undefined || args[name] === "");
  if (missing.length > 0) throw new ToolError(`missing required: ${missing.join(", ")}`);
  return args;
};

/** Runs a tool. Whatever the model can put right comes back as a tool error it can read. */
export const callTool = async ({ env, user }: Pick<TContext, "env" | "user">, tool: TMcpTool, input: unknown) => {
  try {
    const args = checkedArgs(tool, input, user);
    // Tools without a workspace never call the stub, so no object is woken for them.
    let workspaceId = "";
    if ("workspace_slug" in tool.properties) {
      const workspace = await authStub(env).resolveWorkspace(normaliseSlug(args.workspace_slug));
      if (!workspace) throw new ToolError("workspace_not_found");
      workspaceId = workspace.id;
    }
    const output = await tool.run({ env, user, args, stub: workspaceStub(env, workspaceId) });
    return { content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output, isError: false };
  } catch (error) {
    const expected = error instanceof ToolError || error instanceof HttpError || error instanceof Rejection;
    if (!expected) console.error(error);
    const code = expected ? error.message : "internal_error";
    const hint = HINTS[code];
    return { content: [{ type: "text", text: `Error: ${code}${hint ? `. ${hint}` : ""}` }], isError: true };
  }
};

type TAnswer = { status: number; body: unknown };

/** Decodes a header value sent as `=?base64?...?=`, which clients use for names outside plain ASCII. */
const headerValue = (value: string | null) => {
  const encoded = value === null ? null : /^=\?base64\?(.*)\?=$/.exec(value)?.[1];
  if (!encoded) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
};

/** Answers one JSON-RPC message, or null when it needs no answer. */
const answer = async (context: TContext, message: TRequest): Promise<TAnswer | null> => {
  const error = (status: number, code: number, text: string, data?: unknown): TAnswer => ({
    status,
    body: {
      jsonrpc: "2.0",
      id: message?.id ?? null,
      error: { code, message: text, ...(data === undefined ? {} : { data }) },
    },
  });
  if (typeof message !== "object" || message === null) return error(200, -32600, "Invalid Request");
  // A notification (no id) or a client's response to us: nothing to answer.
  if (message.id === undefined || typeof message.method !== "string") return null;
  if (message.jsonrpc !== "2.0") return error(200, -32600, "Invalid Request: expected jsonrpc 2.0");

  const { method, params = {} } = message;
  const { headers } = context;
  const meta = (params._meta ?? {}) as Record<string, unknown>;
  const header = headers.get("mcp-protocol-version");
  const requested = meta[`${META}/protocolVersion`] ?? (method === "initialize" ? null : header);
  if (requested !== null && !VERSIONS.includes(String(requested)))
    return error(400, -32022, "Unsupported protocol version", { supported: VERSIONS, requested });
  const modern = requested === MODERN;
  if (modern) {
    if (meta[`${META}/protocolVersion`] === undefined || typeof meta[`${META}/clientCapabilities`] !== "object")
      return error(400, -32602, `Invalid params: _meta needs ${META}/protocolVersion and ${META}/clientCapabilities`);
    const mismatch =
      header !== requested
        ? "MCP-Protocol-Version"
        : headers.get("mcp-method") !== method
          ? "Mcp-Method"
          : method === "tools/call" && headerValue(headers.get("mcp-name")) !== params.name
            ? "Mcp-Name"
            : null;
    if (mismatch) return error(400, -32020, `The ${mismatch} header is missing or does not match the request`);
  }
  const result = (value: object): TAnswer => ({
    status: 200,
    body: {
      jsonrpc: "2.0",
      id: message.id,
      result: modern
        ? { resultType: "complete", ...value, _meta: { [`${META}/serverInfo`]: serverInfo(context.env) } }
        : value,
    },
  });
  const tools = context.readOnly ? MCP_TOOLS.filter(isRead) : MCP_TOOLS;

  switch (method) {
    case "tools/list":
      return result({ tools: tools.map(listed), ...(modern ? CACHE : {}) });
    case "tools/call": {
      const tool = tools.find((one) => one.name === params.name);
      if (!tool) return error(200, -32602, `Unknown tool: ${String(params.name)}`);
      const slug = (params.arguments as { workspace_slug?: unknown } | undefined)?.workspace_slug;
      if (typeof slug === "string") await context.checkAccess(slug);
      return result(await callTool(context, tool, params.arguments));
    }
    case "server/discover":
      if (modern)
        return result({
          supportedVersions: VERSIONS,
          capabilities: { tools: {} },
          instructions: INSTRUCTIONS,
          ...CACHE,
        });
      break;
    // The handshake and ping exist only in the earlier versions.
    case "initialize":
      if (!modern) {
        const wanted = String(params.protocolVersion ?? "");
        return result({
          protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0],
          capabilities: { tools: {} },
          serverInfo: serverInfo(context.env),
          instructions: INSTRUCTIONS,
        });
      }
      break;
    case "ping":
      if (!modern) return result({});
  }
  return error(modern ? 404 : 200, -32601, `Method not found: ${method}`);
};

/** POST /api/v1/mcp, and /api/v1/mcp/readonly which offers only the tools that change nothing. */
export const handleMcp = async (
  request: Request,
  env: Env,
  user: TUser,
  readOnly: boolean,
  checkAccess: TContext["checkAccess"]
): Promise<Response> => {
  const body = await readJson<TRequest | TRequest[]>(request);
  const context = { env, user, readOnly, headers: request.headers, checkAccess };
  // Notifications get 202 Accepted with no body.
  const accepted = () => new Response(null, { status: 202 });
  if (Array.isArray(body)) {
    // Batches come only from clients of the 2025-03-26 version.
    if (body.length > MAX_MCP_BATCH) throw new HttpError(400, "batch_too_large");
    const answers = (await Promise.all(body.map((message) => answer(context, message)))).filter((one) => one !== null);
    return answers.length > 0 ? json(answers.map((one) => one.body)) : accepted();
  }
  const reply = await answer(context, body);
  return reply ? json(reply.body, { status: reply.status }) : accepted();
};
