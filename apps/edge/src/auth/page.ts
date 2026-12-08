// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A small branded page for the few moments the Worker answers a browser directly (a Google
// sign-in that could not finish). Same look as apps/web/public/auth/magic-link.html.

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const STYLE = `:root{--bg:#fafaf9;--card:#fff;--text:#18181b;--muted:#57534e;--line:#e7e5e4;--brand:#2563eb;--brand-text:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#09090b;--card:#18181b;--text:#f5f5f4;--muted:#a8a29e;--line:#27272a;--brand:#2563eb;--brand-text:#ffffff}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem 1rem;background:radial-gradient(38rem 26rem at 32% 38%, rgb(37 99 235 / 0.16), transparent 70%), radial-gradient(34rem 24rem at 70% 68%, rgb(249 115 22 / 0.1), transparent 70%), var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:26rem;padding:2rem;border:1px solid var(--line);border-radius:1rem;background:var(--card);text-align:center}
.mark{width:3rem;height:3rem;margin:0 auto 1.25rem;display:block}h1{margin:0 0 .5rem;font-size:1.35rem}p{margin:0 0 1.5rem;color:var(--muted)}
a{display:inline-flex;justify-content:center;width:100%;padding:.75rem 1rem;border-radius:.6rem;background:var(--brand);color:var(--brand-text);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
a.secondary{margin-top:.6rem;background:transparent;color:var(--text);border:1px solid var(--line)}`;

const MARK = `<svg class="mark" viewBox="8 8 86 86" aria-hidden="true"><path fill="#f97316" d="M69.23 24.68A34 34 0 1 1 24.68 69.23A33 33 0 0 0 69.23 24.68Z"/><circle cx="40" cy="40" r="28" fill="#2563eb"/></svg>`;

/** A page with a title, one sentence and a button back to the sign-in page; with `retry`, a button
 * that tries again comes first. */
export const messagePage = (
  title: string,
  message: string,
  status: number,
  headers: HeadersInit = {},
  retry?: { href: string; label: string }
) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>${escapeHtml(title)} · Incursion</title><style>${STYLE}</style></head>` +
      `<body><main>${MARK}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>` +
      (retry
        ? `<a href="${escapeHtml(retry.href)}">${escapeHtml(retry.label)}</a><a class="secondary" href="/">Back to sign-in</a>`
        : `<a href="/">Back to sign-in</a>`) +
      `</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } }
  );
