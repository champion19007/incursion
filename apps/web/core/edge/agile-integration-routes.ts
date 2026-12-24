/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Provider connections on the edge backend (phase 4l), answering Django's
// AgileIntegrationsEndpoint from the synced copy. The webhooks themselves are received and
// checked by the Worker (apps/edge/src/workspace/hooks.ts).
// Differences from Django:
// - A Slack connection's webhook address goes straight to the server (workspace/slack.ts), never
//   into the synced copy.
// - The receiver's address names the workspace as well as the connection.
// - The signing secret is derived on the server, not stored; it is fetched once, right after the
//   connection is made, and only its maker is given it.

import { iso, planningRole } from "./planning-tools";
import { one, route, rows, writeExplained } from "./router";
import { bodyOf, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const PATH = "/api/workspaces/:slug/projects/:projectId/agile/integrations";
const ADMIN = 20;
const PROVIDERS = new Set(["github", "gitlab", "bitbucket", "gogs", "slack"]);
// Slack, Discord and Teams webhooks, as the server checks them again (apps/edge/src/workspace/slack.ts).
const CHAT_URLS = [
  /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{10,200}$/,
  /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[A-Za-z0-9_-]{20,100}$/,
  /^https:\/\/[a-z0-9.-]+\.environment\.api\.powerplatform\.com(:443)?\/powerautomate\/[\w/-]{10,300}\/triggers\/manual\/paths\/invoke\?[\w=&%./~-]{10,500}$/,
];
const REPOSITORY_HINT = "Enter the exact provider repository path, such as owner/repository.";

const MESSAGES = {
  codes: {
    project_admin_required: "Only administrators can configure provider connections.",
    too_many_integrations: "At most 20 provider connections per project.",
  },
  fields: {
    repository: REPOSITORY_HINT,
    provider: "Choose GitHub, GitLab, Bitbucket, Gitea or Gogs, or a chat tool.",
    slack: "Paste an incoming-webhook address from Slack, Discord or Microsoft Teams.",
  },
};

const adminScope = async (context: Parameters<typeof scope>[0], slug: string, projectId: string) => {
  const s = await scope(context, slug);
  if ((await planningRole(s, projectId)) < ADMIN) {
    throw new EdgeHttpError(403, { detail: MESSAGES.codes.project_admin_required });
  }
  return s;
};

const receiverPath = (s: TScope, integrationId: string) => `/api/agile-hooks/${s.workspace.id}/${integrationId}`;

route("GET", PATH, async (_r, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const deliveries = await rows(
    s.copy,
    "SELECT integration_id, event, result, created_at FROM agile_deliveries WHERE project_id = ? ORDER BY created_at DESC, id",
    projectId
  );
  return (
    await rows(s.copy, "SELECT * FROM agile_integrations WHERE project_id = ? ORDER BY created_at, id", projectId)
  ).map((row) => ({
    id: String(row.id),
    provider: String(row.provider),
    repository: String(row.repository),
    is_active: row.is_active === 1,
    receiver_path: row.provider === "slack" ? null : receiverPath(s, String(row.id)),
    deliveries: deliveries
      .filter((delivery) => delivery.integration_id === row.id)
      .slice(0, 10)
      .map((delivery) => ({
        event: String(delivery.event),
        result: JSON.parse(String(delivery.result)) as Record<string, unknown>,
        created_at: iso(delivery.created_at),
      })),
  }));
});

route("POST", PATH, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const input = bodyOf(request.body);
  const provider = String(input.provider ?? "");
  if (!PROVIDERS.has(provider)) throw new EdgeHttpError(400, { provider: [MESSAGES.fields.provider] });
  const webhookUrl = String(input.webhook_url ?? "").trim();
  // A Slack connection has no repository; the label keeps the row's shape.
  const repository = provider === "slack" ? "slack" : String(input.repository ?? "");
  if (provider === "slack" && !CHAT_URLS.some((pattern) => pattern.test(webhookUrl))) {
    throw new EdgeHttpError(400, { detail: MESSAGES.fields.slack });
  }
  if (provider !== "slack" && (!/^[\w.\-/]{1,255}$/.test(repository) || input.webhook_url)) {
    throw new EdgeHttpError(400, { detail: REPOSITORY_HINT });
  }
  // The secret comes from the server, so the connection has to be confirmed there first.
  if ((await s.copy.status()) !== "live") {
    throw new EdgeHttpError(400, { detail: "Go online to add a provider connection." });
  }
  const integrationId = context.newId();
  await writeExplained(MESSAGES, context, s.copy, "agile_integration", "create", integrationId, {
    project_id: projectId,
    provider,
    repository,
  });
  if (provider === "slack") {
    try {
      await context.api.setSlackWebhook(slug!, integrationId, webhookUrl);
    } catch (error) {
      // A connection with no address would post nothing; take it back.
      await writeExplained(MESSAGES, context, s.copy, "agile_integration", "delete", integrationId);
      throw error;
    }
    return { id: integrationId, secret: null, receiver_path: null };
  }
  return {
    id: integrationId,
    secret: await context.api.webhookSecret(slug!, integrationId),
    receiver_path: receiverPath(s, integrationId),
  };
});

route("DELETE", PATH, async (request, context, { slug, projectId }) => {
  const s = await adminScope(context, slug!, projectId!);
  const integrationId = String(bodyOf(request.body).id ?? "");
  const row = await one(
    s.copy,
    "SELECT id FROM agile_integrations WHERE id = ? AND project_id = ?",
    integrationId,
    projectId
  );
  if (!row) throw new EdgeHttpError(404, { detail: "Not found." });
  await writeExplained(MESSAGES, context, s.copy, "agile_integration", "delete", integrationId);
  return null;
});
