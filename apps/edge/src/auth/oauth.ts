// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// "Sign in with Incursion" for other apps (OAuth 2.1, authorization code with PKCE), so an AI tool or
// an integration connects with one approval instead of a pasted token. It follows the MCP
// authorization specification (2026-07-28). What a person approves is a row in api_tokens
// (auth-do.ts), listed in their settings under the app's name; deleting it disconnects the app.
//
// Anyone may register an app, so a registration proves nothing and is not stored: the client id we
// give out simply is the app's name and return addresses, encoded. What protects people is the
// approval page, which names the place they are sent back to, and PKCE.

import type { Env } from "../env";
import { HttpError, readBody } from "../http";
import { checkWebhookUrl } from "../workspace/webhooks";
import { base64url, fromBase64url } from "./tokens";

/** What an app may be given. `mcp` scopes open only the MCP addresses; `api` opens the whole API. */
export const SCOPES = {
  "mcp:read": ["Look up your workspaces, projects, work items and docs"],
  mcp: [
    "Look up your workspaces, projects, work items and docs",
    "Create, change and delete them for you, wherever you can",
  ],
  api: [
    "See and change everything you can in your workspaces, including their settings",
    "Stay connected until you disconnect it",
  ],
} as const;
export type TScope = keyof typeof SCOPES;

export type TOauthClient = { id: string; name: string; redirects: string[] };
export type TOauthRequest = {
  client: TOauthClient;
  redirectUri: string;
  state: string | null;
  challenge: string;
  scope: TScope;
};

const MCP_PATH = "/api/v1/mcp";
const originOf = (env: Pick<Env, "APP_ORIGIN">) => new URL(env.APP_ORIGIN).origin;

/** The documents under /.well-known that tell an app how to sign people in, or null for another path. */
export const oauthMetadata = (pathname: string, env: Pick<Env, "APP_ORIGIN">) => {
  const origin = originOf(env);
  const RESOURCE = "/.well-known/oauth-protected-resource";
  if (pathname === "/.well-known/oauth-authorization-server")
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      // `api` is left out: some apps ask for everything that is listed.
      // `offline_access` tells ChatGPT that it gets a refresh token; every AI tool does, asked or not.
      scopes_supported: ["mcp", "mcp:read", "offline_access"],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    };
  const readOnly = pathname === `${RESOURCE}${MCP_PATH}/readonly`;
  if (!readOnly && pathname !== RESOURCE && pathname !== `${RESOURCE}${MCP_PATH}`) return null;
  return {
    resource: `${origin}${MCP_PATH}${readOnly ? "/readonly" : ""}`,
    resource_name: "Incursion",
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [readOnly ? "mcp:read" : "mcp"],
  };
};

/** The WWW-Authenticate header that makes an AI tool open the sign-in page. */
export const mcpChallenge = (env: Pick<Env, "APP_ORIGIN">, readOnly: boolean, hadToken: boolean) =>
  `Bearer resource_metadata="${originOf(env)}/.well-known/oauth-protected-resource${MCP_PATH}${readOnly ? "/readonly" : ""}", ` +
  `scope="${readOnly ? "mcp:read" : "mcp"}"${hadToken ? ', error="invalid_token"' : ""}`;

// Apps

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** Schemes a browser would run or open itself instead of handing to an app. */
const NOT_AN_APP = /^(javascript|data|vbscript|file|blob|about|filesystem|view-source|wss?|ftp):$/;

const parsed = (uri: unknown) => {
  if (typeof uri !== "string" || uri.length > 500) return null;
  try {
    return new URL(uri);
  } catch {
    return null;
  }
};

/** Whether people may be sent back here: https, this computer, or an app's own scheme (cursor://...). */
export const isReturnAddress = (uri: unknown) => {
  const url = parsed(uri);
  if (!url || url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return LOOPBACK.has(url.hostname);
  return !NOT_AN_APP.test(url.protocol);
};

/** One of the app's own addresses. An app on this computer picks its port as it starts (RFC 8252, 7.3). */
const isRegistered = (client: TOauthClient, uri: string) => {
  const withoutPort = (value: string) => {
    const url = parsed(value);
    if (url?.protocol !== "http:" || !LOOPBACK.has(url.hostname)) return value;
    url.port = "";
    return url.href;
  };
  return client.redirects.some((one) => one === uri || withoutPort(one) === withoutPort(uri));
};

const clientOf = (id: string, name: unknown, redirects: unknown): TOauthClient | null => {
  if (!Array.isArray(redirects) || redirects.length === 0 || redirects.length > 10) return null;
  if (!redirects.every(isReturnAddress)) return null;
  // Control and direction characters could make the approval page read differently from what it says.
  const clean =
    typeof name === "string"
      ? name
          .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
          .trim()
          .slice(0, 60)
      : "";
  return { id, name: clean || "An app", redirects };
};

const ID_PREFIX = "app_";

/** Dynamic client registration (RFC 7591): the app's client id. */
export const registerClient = (input: { client_name?: unknown; redirect_uris?: unknown }) => {
  const client = clientOf("", input.client_name, input.redirect_uris);
  if (!client) throw new HttpError(400, "invalid_redirect_uri");
  const id = ID_PREFIX + base64url(new TextEncoder().encode(JSON.stringify([client.name, ...client.redirects])));
  if (id.length > 2000) throw new HttpError(400, "invalid_client_metadata");
  return { ...client, id };
};

const MAX_CLIENT_DOCUMENT = 16 * 1024;

/** The app behind a client id: one we gave out, or an https address where the app describes itself. */
export const findClient = async (id: string, fetcher: typeof fetch = fetch): Promise<TOauthClient | null> => {
  try {
    if (id.startsWith(ID_PREFIX)) {
      const [name, ...redirects] = JSON.parse(
        new TextDecoder().decode(fromBase64url(id.slice(ID_PREFIX.length)))
      ) as unknown[];
      return clientOf(id, name, redirects);
    }
    // The same rule as for webhooks: a public https name, never this server's own network.
    if (checkWebhookUrl(id) !== id || new URL(id).pathname === "/") return null;
    const response = await fetcher(id, {
      headers: { accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 200) return null;
    // readBody counts bytes, so a huge document is dropped instead of held.
    const body = await readBody(new Request(id, { method: "POST", body: response.body }), MAX_CLIENT_DOCUMENT);
    const document = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
    return document.client_id === id ? clientOf(id, document.client_name, document.redirect_uris) : null;
  } catch {
    return null;
  }
};

/** Who the approval page says is asking: a web address, or an app on this computer. */
export const returnsTo = (redirectUri: string) => {
  const url = new URL(redirectUri);
  if (url.protocol === "https:") return url.host;
  return url.protocol === "http:" ? "an app on this computer" : `the ${url.protocol.slice(0, -1)} app on this computer`;
};

// The request to approve

/** The app's return address with the answer on it. */
export const answerUrl = (
  env: Pick<Env, "APP_ORIGIN">,
  uri: string,
  state: string | null,
  answer: Record<string, string>
) => {
  const url = new URL(uri);
  for (const [name, value] of Object.entries({ ...answer, ...(state ? { state } : {}), iss: originOf(env) }))
    url.searchParams.set(name, value);
  return url.href;
};

const scopeOf = (env: Pick<Env, "APP_ORIGIN">, asked: string[], resource: string | null): TScope | null => {
  const target = resource?.replace(/\/$/, "") ?? null;
  const origin = originOf(env);
  if (
    target !== null &&
    ![origin, `${origin}/api/v1`, `${origin}${MCP_PATH}`, `${origin}${MCP_PATH}/readonly`].includes(target)
  )
    return null;
  if (target === `${origin}${MCP_PATH}/readonly`) return "mcp:read";
  if (asked.includes("api") && target !== `${origin}${MCP_PATH}`) return "api";
  return asked.includes("mcp:read") && !asked.includes("mcp") ? "mcp:read" : "mcp";
};

/** The fields of an authorization request; the approval page sends these back, and nothing else. */
export const REQUEST_FIELDS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "state",
  "scope",
  "code_challenge",
  "code_challenge_method",
  "resource",
];

/**
 * Checks an authorization request. Mistakes are told to the person, never sent to the app: anyone can
 * register an address, so answering there without an approval would let a link to us lead anywhere
 * (RFC 9700, 4.11.2).
 */
export const checkRequest = async (
  params: URLSearchParams,
  env: Pick<Env, "APP_ORIGIN">,
  fetcher: typeof fetch = fetch
): Promise<{ request: TOauthRequest } | { refused: string }> => {
  const client = await findClient(params.get("client_id") ?? "", fetcher);
  if (!client)
    return { refused: "Incursion could not read who is asking. Start again from the app you want to connect." };
  const redirectUri = params.get("redirect_uri") ?? (client.redirects.length === 1 ? client.redirects[0]! : "");
  if (!isReturnAddress(redirectUri) || !isRegistered(client, redirectUri))
    return { refused: "The app asked to send you to an address it did not register, so nothing was shared." };
  const wrong = (error: string) => ({ refused: `${client.name} sent a request Incursion cannot use (${error}).` });
  if (params.get("response_type") !== "code") return wrong("unsupported_response_type");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) return wrong("invalid_request");
  const scope = scopeOf(env, (params.get("scope") ?? "").split(" "), params.get("resource"));
  if (!scope) return wrong("invalid_target");
  return { request: { client, redirectUri, state: params.get("state"), challenge, scope } };
};
