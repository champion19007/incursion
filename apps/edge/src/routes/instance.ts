// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { CLIENT_SCHEMA_VERSION } from "@incursion/edge-sync";
import { type TWorkspaceCreation, WORKSPACE_CREATION } from "../auth/auth-do";
import { AUTH_MIGRATIONS } from "../auth/schema";
import { authStub } from "../auth/stub";
import { HttpError, json, normaliseEmail, readJson } from "../http";
import { COMPATIBILITY_DATE } from "../ops/diagnostics";
import { PROTOCOL_VERSION } from "../workspace/protocol";
import { WORKSPACE_SCHEMA_VERSION } from "../workspace/schema";
import { authenticate, requireInstanceAdmin, unwrap } from "./caller";
import { route } from "./router";

// Feedback

/** Help menu > Send feedback: { kind: bug | idea | question | other, message, page?, workspaceSlug? }. */
route("POST", "/api/feedback", async (request, env) => {
  const { user } = await authenticate(request, env);
  const body = await readJson<Record<string, unknown>>(request);
  return json(unwrap(await authStub(env).submitFeedback(user.id, body)), { status: 201 });
});

/** One CSV cell. A leading = + - @ would run as a formula in a spreadsheet; an apostrophe keeps it text. */
const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

/** Turns off two-factor sign-in for someone locked out: { email }. Their password or email link still applies. */
route("POST", "/api/admin/two-factor/reset", async (request, env) => {
  const admin = await requireInstanceAdmin(request, env);
  const email = normaliseEmail((await readJson<{ email?: unknown }>(request)).email);
  // An admin's own needs a code, in Profile > Security, like everyone's.
  if (email === admin.email) throw new HttpError(400, "own_account");
  if (!(await authStub(env).resetTwoFactor(email))) throw new HttpError(404, "two_factor_not_on");
  return json({ ok: true });
});

/** Everything people sent, newest first; ?format=csv downloads it as a spreadsheet. */
route("GET", "/api/admin/feedback", async (request, env) => {
  const user = await requireInstanceAdmin(request, env);
  const feedback = unwrap(await authStub(env).listFeedback(user.id));
  if (new URL(request.url).searchParams.get("format") !== "csv") return json({ feedback });
  const cell = csvCell;
  const rows = feedback.map((f) =>
    [new Date(f.created_at * 1000).toISOString(), f.email, f.kind, f.workspace_slug, f.page, f.message].map(cell)
  );
  const csv = [["Time (UTC)", "From", "Kind", "Workspace", "Page", "Message"].map(cell), ...rows]
    .map((row) => row.join(","))
    .join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="incursion-feedback.csv"',
      "cache-control": "no-store",
    },
  });
});

// Help > Diagnostics: what to paste into a bug report. Presence of settings only, never values.
route("GET", "/api/admin/diagnostics", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const auth = authStub(env);
  return json({
    hosting: env.SELF_HOSTED === "1" ? "self-hosted" : "cloudflare",
    compatibilityDate: COMPATIBILITY_DATE,
    syncProtocol: PROTOCOL_VERSION,
    clientSchema: CLIENT_SCHEMA_VERSION,
    workspaceSchema: WORKSPACE_SCHEMA_VERSION,
    authSchema: AUTH_MIGRATIONS.length,
    origin: env.APP_ORIGIN,
    signUp: env.ALLOW_SIGNUP === "1" ? "open" : "invitation only",
    email: { mode: env.MAIL_MODE || "not set", ready: await auth.mailReady() },
    configured: {
      rsaSigningKey: Boolean(env.RSA_SIGNING_KEY),
      rsaSealingKey: Boolean(env.RSA_SEALING_KEY),
      alertRecipient: Boolean(env.ALERT_EMAIL_TO),
      googleSignIn: Boolean(env.GOOGLE_CLIENT_ID),
      githubSignIn: Boolean(env.GITHUB_OAUTH_CLIENT_ID),
      gitlabSignIn: Boolean(env.GITLAB_OAUTH_CLIENT_ID),
    },
    ...(await auth.recentErrors()),
    generatedAt: new Date().toISOString(),
  });
});

// Help > Instance settings: soft guardrails. Defaults: anyone creates workspaces, no storage cap.
route("GET", "/api/admin/settings", async (request, env) => {
  await requireInstanceAdmin(request, env);
  return json(await authStub(env).instanceSettings());
});

route("PUT", "/api/admin/settings", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const body = await readJson<{ workspaceCreation?: unknown; attachmentCapMb?: unknown }>(request);
  if (!WORKSPACE_CREATION.includes(body.workspaceCreation as TWorkspaceCreation))
    throw new HttpError(400, "invalid_workspace_creation");
  const cap = body.attachmentCapMb ?? null;
  if (cap !== null && !(Number.isInteger(cap) && (cap as number) > 0 && (cap as number) <= 10_000_000))
    throw new HttpError(400, "invalid_attachment_cap");
  return json(
    await authStub(env).setInstanceSettings({
      workspaceCreation: body.workspaceCreation as TWorkspaceCreation,
      attachmentCapMb: cap as number | null,
    })
  );
});

route("GET", "/api/admin/safety-nets", async (request, env) => {
  await requireInstanceAdmin(request, env);
  const tests = await env.FILES.list({ prefix: "backups/restore-tests/" });
  const latest = tests.objects.toSorted((a, b) => b.key.localeCompare(a.key))[0];
  const auth = await env.FILES.list({ prefix: "backups/auth/" });
  return json({
    configured: {
      email: await authStub(env).mailReady(),
      alertRecipient: Boolean(env.ALERT_EMAIL_TO),
      analytics: Boolean(env.CF_ACCOUNT_ID && env.CF_ANALYTICS_TOKEN),
    },
    latestAuthExport:
      auth.objects
        .map((o) => o.key)
        .toSorted()
        .at(-1) ?? null,
    latestRestoreTest: latest ? await (await env.FILES.get(latest.key))?.json() : null,
  });
});
