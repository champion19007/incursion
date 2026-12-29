// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code
  ) {
    super(message);
  }
}

/** A JSON response. */
export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...init.headers },
  });

/** The response for a thrown error. An unexpected one is logged and its message kept from the caller. */
export const errorResponse = (error: unknown) => {
  if (error instanceof HttpError) return json({ error: error.code, message: error.message }, { status: error.status });
  console.error(error);
  return json({ error: "internal_error" }, { status: 500 });
};

/** The largest JSON body any route takes: a long AI chat. */
export const MAX_JSON_BYTES = 8 * 1024 * 1024;

/** Reads a body of at most maxBytes. Not every request says its length, so the bytes are counted too. */
export const readBody = async (request: Request, maxBytes: number): Promise<ArrayBuffer> => {
  const tooLarge = () => new HttpError(413, "payload_too_large");
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
};

/** The JSON object in a request's body; refused when it is something else or too large. */
export const readJson = async <T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> => {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new HttpError(415, "json_required");
  }
  // Every route reads fields from the body, so `null` or a bare number is as wrong as broken JSON.
  let body: unknown = null;
  try {
    body = JSON.parse(new TextDecoder().decode(await readBody(request, maxBytes)));
  } catch (error) {
    if (error instanceof HttpError) throw error;
  }
  if (typeof body !== "object" || body === null) throw new HttpError(400, "invalid_json");
  return body as T;
};

export const SESSION_COOKIE = "qq_session";

/** One cookie's value. */
export const getCookie = (request: Request, name: string): string | undefined => {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key !== name) continue;
    try {
      return decodeURIComponent(rest.join("="));
    } catch {
      return undefined; // Not a cookie this app set.
    }
  }
  return undefined;
};

/** HttpOnly, SameSite=Lax session cookie; Secure whenever the app origin is HTTPS. */
export const sessionCookie = (appOrigin: string, value: string, maxAgeSeconds: number) => {
  const secure = appOrigin.startsWith("https://") ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
};

/**
 * Cross-site request forgery guard for state-changing requests and WebSocket upgrades:
 * the browser's Origin must be the app origin. Requests without Origin (curl, tests) pass
 * only when they also carry no session cookie.
 */
export const assertSameOrigin = (request: Request, appOrigin: string) => {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ") && !getCookie(request, SESSION_COOKIE)) {
    return;
  }
  const origin = request.headers.get("origin");
  if (origin === null) {
    if (getCookie(request, SESSION_COOKIE)) throw new HttpError(403, "origin_required");
    return;
  }
  if (origin !== new URL(appOrigin).origin) throw new HttpError(403, "bad_origin");
};

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,63}$/;
/** An email address in the form it is stored in; refused when it is not one. */
export const normaliseEmail = (value: unknown): string => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!EMAIL.test(email)) throw new HttpError(400, "invalid_email");
  return email;
};

const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/;
/** A workspace's address name in the form it is stored in; refused when it is not one. */
export const normaliseSlug = (value: unknown): string => {
  const slug = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SLUG.test(slug)) throw new HttpError(400, "invalid_slug");
  return slug;
};
