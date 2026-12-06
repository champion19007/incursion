// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// A small branded page for the few moments the Worker answers a browser directly (a Google
// sign-in that could not finish). Same look as apps/web/public/auth/magic-link.html.

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const STYLE = `:root{--bg:#f5f7fb;--card:#ffffff;--text:#0b1220;--muted:#5b6478;--line:#e2e7f0;--brand:#3360f0;--brand-text:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0b1220;--card:#111a2e;--text:#e8edf7;--muted:#94a3bf;--line:#1f2b46}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem 1rem;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:26rem;padding:2rem;border:1px solid var(--line);border-radius:1rem;background:var(--card);text-align:center}
.brand{display:flex;align-items:center;justify-content:center;gap:.6rem;margin:0 0 1.5rem;font-size:1.05rem;font-weight:600;letter-spacing:-.01em}.mark{width:2.25rem;height:2.25rem}h1{margin:0 0 .5rem;font-size:1.35rem}p{margin:0 0 1.5rem;color:var(--muted)}
a{display:inline-flex;justify-content:center;width:100%;padding:.75rem 1rem;border-radius:.6rem;background:var(--brand);color:var(--brand-text);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid var(--brand);outline-offset:2px}`;

const MARK = `<div class="brand"><svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#0b1220"/><path d="M15 47c11 0 10-15 17-15s7-14 17-14" fill="none" stroke="#4f7cff" stroke-width="6" stroke-linecap="round"/><circle cx="15" cy="47" r="4.5" fill="#8fb0ff"/><circle cx="49" cy="18" r="6" fill="#fff"/></svg><span>Incursion</span></div>`;

/** A page with a title, one sentence and a button back to the sign-in page. */
export const messagePage = (title: string, message: string, status: number, headers: HeadersInit = {}) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>${escapeHtml(title)} · Incursion</title><style>${STYLE}</style></head>` +
      `<body><main>${MARK}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a href="/">Back to sign-in</a></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } }
  );
