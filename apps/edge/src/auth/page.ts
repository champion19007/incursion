// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A small branded page for the few moments the Worker answers a browser directly (a Google
// sign-in that could not finish). Same look as apps/web/public/auth/magic-link.html.

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const STYLE = `:root{--bg:#fafafa;--card:#ffffff;--text:#18181b;--muted:#5c5e63;--line:#e4e4e7;--brand:#18181b;--brand-text:#ffffff}
@media (prefers-color-scheme:dark){:root{--bg:#131417;--card:#1a1c20;--text:#f3f4f6;--muted:#989da8;--line:#2b2e35;--brand:#f3f4f6;--brand-text:#090a0c}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem 1rem;background:radial-gradient(38rem 26rem at 32% 38%, rgb(127 132 144 / 0.12), transparent 70%), radial-gradient(34rem 24rem at 70% 68%, rgb(127 132 144 / 0.08), transparent 70%), var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:26rem;padding:2rem;border:1px solid var(--line);border-radius:1rem;background:var(--card);text-align:center}
.mark{width:3rem;height:3rem;margin:0 auto 1.25rem;display:block}h1{margin:0 0 .5rem;font-size:1.35rem}p{margin:0 0 1.5rem;color:var(--muted)}
a,button{display:inline-flex;justify-content:center;width:100%;padding:.75rem 1rem;border-radius:.6rem;background:var(--brand);color:var(--brand-text);font:inherit;font-weight:600;text-decoration:none;border:1px solid transparent;cursor:pointer}
a:focus-visible,button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.secondary{margin-top:.6rem;background:transparent;color:var(--text);border-color:var(--line)}
ul{margin:0 0 1.5rem;padding:1rem 1rem 1rem 2.1rem;text-align:left;border:1px solid var(--line);border-radius:.6rem}li+li{margin-top:.4rem}
strong{color:var(--text)}.note{margin:1.25rem 0 0;font-size:.85rem}`;

const MARK = `<svg class="mark" viewBox="8 8 86 86" aria-hidden="true"><path fill="#7f8490" d="M69.23 24.68A34 34 0 1 1 24.68 69.23A33 33 0 0 0 69.23 24.68Z"/><circle cx="40" cy="40" r="28" fill="var(--text)"/></svg>`;

/** A page with a title, one sentence and a button back to the sign-in page; with `retry`, a button
 * that tries again comes first. With `announces`, for a window opened from the app,
 * it says it is done on that channel (`said`, if there is something to tell) and closes itself. */
export const messagePage = (
  title: string,
  message: string,
  status: number,
  headers: HeadersInit = {},
  retry?: { href: string; label: string },
  announces?: string,
  said = "done"
) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>${escapeHtml(title)} · Incursion</title><style>${STYLE}</style></head>` +
      `<body><main>${MARK}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>` +
      (retry
        ? `<a href="${escapeHtml(retry.href)}">${escapeHtml(retry.label)}</a><a class="secondary" href="/">Back to sign-in</a>`
        : announces
          ? `<a href="/">Open Incursion</a><script>new BroadcastChannel(${JSON.stringify(announces)}).postMessage(${JSON.stringify(said).replaceAll("<", "\\u003c")});window.close()</script>`
          : `<a href="/">Back to sign-in</a>`) +
      `</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } }
  );

/** Asks a signed-in person whether an app may act for them (auth/oauth.ts). `fields` are sent back with the answer. */
export const approvalPage = (input: {
  app: string;
  returnsTo: string;
  email: string;
  can: readonly string[];
  fields: Iterable<[string, string]>;
}) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>Connect ${escapeHtml(input.app)} · Incursion</title><style>${STYLE}</style></head>` +
      `<body><main>${MARK}<h1>Connect ${escapeHtml(input.app)} to Incursion?</h1>` +
      `<p>You are signed in as <strong>${escapeHtml(input.email)}</strong>. It will be able to:</p>` +
      `<ul>${input.can.map((one) => `<li>${escapeHtml(one)}</li>`).join("")}</ul>` +
      `<form method="post" action="/api/oauth/authorize">` +
      [...input.fields]
        .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
        .join("") +
      `<button name="answer" value="allow">Allow</button><button class="secondary" name="answer" value="deny">Cancel</button></form>` +
      `<p class="note">Next you go back to <strong>${escapeHtml(input.returnsTo)}</strong>. Allow this only if you started it there. ` +
      `You can disconnect it any time in Settings, under Personal Access Tokens.</p></main></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        // Never inside another site's page, where someone could be tricked into clicking Allow.
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        "x-frame-options": "DENY",
      },
    }
  );
