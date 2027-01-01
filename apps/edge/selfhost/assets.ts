// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The web app's static files for self-hosting, served from a workerd disk service. Does what the
// Cloudflare assets binding does for this app: content types, "/privacy" -> privacy.html, the
// single-page-app fallback to index.html, long caching for hashed files under /assets/, and the
// headers from its _headers file.

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  map: "application/json",
  wasm: "application/wasm",
};

/** The headers in the build's _headers file, which all belong to its one "/*" rule. */
export const pageHeaders = (file: string) =>
  [...file.matchAll(/^ {2}([\w-]+): (.+?)\r?$/gm)].map(([, name, value]) => [name!.toLowerCase(), value!] as const);

const extension = (path: string) => path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();

export const staticAssets = (disk: Fetcher): Fetcher => {
  // A directory answers with a JSON listing; only a file counts as found.
  const read = async (path: string, method: string) => {
    const response = await disk.fetch(new Request(`http://static${path}`, { method }));
    const isFile = response.ok && response.headers.get("content-type") !== "application/json";
    return isFile ? response : null;
  };

  let headersFile: Promise<string> | undefined;
  const pageHeadersOnce = async () => {
    headersFile ??= disk.fetch(new Request("http://static/_headers")).then((response) => {
      if (!response.ok) throw new Error("The web build has no _headers file.");
      return response.text();
    });
    // Not kept when it fails, so that the next request tries again.
    headersFile.catch(() => (headersFile = undefined));
    return pageHeaders(await headersFile);
  };

  const fetchAsset = async (request: Request) => {
    const method = request.method === "HEAD" ? "HEAD" : "GET";
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response("method not allowed", { status: 405 });
    const path = decodeURIComponent(new URL(request.url).pathname);
    // Only _headers is private at the top. Deeper down, the build names some scripts "_...".
    const hidden = path.includes("..") || path.startsWith("/_") || path.includes("/.");

    let served = path;
    let file = hidden || path.endsWith("/") ? null : await read(path, method);
    if (!file && !hidden && !extension(path)) file = await read((served = `${path.replace(/\/$/, "")}.html`), method);
    if (!file) file = await read((served = "/index.html"), method);
    if (!file) return new Response("not found", { status: 404 });

    const headers = new Headers(await pageHeadersOnce());
    headers.set("content-type", TYPES[extension(served) ?? ""] ?? "application/octet-stream");
    const length = file.headers.get("content-length");
    if (length) headers.set("content-length", length);
    headers.set(
      "cache-control",
      served.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate"
    );
    return new Response(method === "HEAD" ? null : file.body, { headers });
  };

  return { fetch: fetchAsset } as unknown as Fetcher;
};
