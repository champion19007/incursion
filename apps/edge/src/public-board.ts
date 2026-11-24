// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The public, read-only page of a published project (/spaces/issues/<anchor>): work items
// grouped by state, as a board or a list. Server-rendered HTML with no script; every value is
// escaped, and the response's Content-Security-Policy allows nothing but inline styles.

type TBoard = {
  project: { name: string; identifier: string };
  layout: "kanban" | "list";
  states: { id: string; name: string; state_group: string; color: string }[];
  items: {
    key: string;
    name: string;
    stateId: string;
    priority: string;
    labels: string[];
    targetDate: string | null;
  }[];
};

export const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const GROUP_ORDER = ["backlog", "unstarted", "started", "completed", "cancelled"];
const COLOR = /^#[0-9a-f]{3,8}$/i;

export const renderBoard = (board: TBoard) => {
  const states = board.states.toSorted(
    (a, b) => GROUP_ORDER.indexOf(a.state_group) - GROUP_ORDER.indexOf(b.state_group)
  );
  const column = (state: TBoard["states"][number]) => {
    const items = board.items.filter((item) => item.stateId === state.id);
    const cards = items
      .map(
        (item) => `<li class="card">
  <div class="key">${escapeHtml(item.key)}${item.priority !== "none" ? ` · <span class="pri">${escapeHtml(item.priority)}</span>` : ""}</div>
  <div class="name">${escapeHtml(item.name)}</div>
  ${item.labels.length > 0 || item.targetDate ? `<div class="meta">${item.labels.map((label) => `<span class="label">${escapeHtml(label)}</span>`).join("")}${item.targetDate ? `<span class="due">Due ${escapeHtml(item.targetDate)}</span>` : ""}</div>` : ""}
</li>`
      )
      .join("");
    const color = COLOR.test(state.color) ? state.color : "#888888";
    return `<section class="col"><h2><span class="dot" style="background:${color}"></span>${escapeHtml(state.name)} <span class="count">${items.length}</span></h2><ul>${cards || '<li class="empty">Nothing here</li>'}</ul></section>`;
  };
  const title = escapeHtml(board.project.name);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>
:root{color-scheme:light dark;--bg:#f6f7f9;--fg:#1d2433;--muted:#667085;--card:#fff;--line:#e4e7ec}
@media (prefers-color-scheme:dark){:root{--bg:#111318;--fg:#e8eaef;--muted:#98a2b3;--card:#1b1e25;--line:#2b2f38}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:20px 16px 8px;max-width:1400px;margin:0 auto}h1{font-size:20px;margin:0}header p{margin:4px 0 0;color:var(--muted)}
main{padding:8px 16px 32px;max-width:1400px;margin:0 auto;display:grid;gap:12px}
main.kanban{grid-auto-flow:column;grid-auto-columns:minmax(260px,1fr);overflow-x:auto}
.col{background:transparent}h2{font-size:13px;margin:8px 0;display:flex;align-items:center;gap:8px}
.dot{width:10px;height:10px;border-radius:50%;display:inline-block}.count{color:var(--muted);font-weight:400}
ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}
.key{color:var(--muted);font-size:12px}.pri{text-transform:capitalize}.name{margin-top:2px;overflow-wrap:anywhere}
.meta{margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--muted)}
.label{border:1px solid var(--line);border-radius:999px;padding:0 8px}.empty{color:var(--muted);font-size:12px;padding:4px 0}
footer{text-align:center;color:var(--muted);font-size:12px;padding:0 16px 24px}
</style>
</head>
<body>
<header><h1>${title}</h1><p>${board.items.length} work items · read-only</p></header>
<main class="${board.layout}">${states.map(column).join("")}</main>
<footer>Shared from Qwertyqas</footer>
</body>
</html>`;
};

/** Headers for a public page: cached briefly, never framed, no script or outside loads. */
export const PUBLIC_PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=60",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
  "referrer-policy": "no-referrer",
};
