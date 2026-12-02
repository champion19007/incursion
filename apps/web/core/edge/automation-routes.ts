/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Automation rules routes on the edge backend, answered from the synced copy.
// Project members can list rules; only project admins can create, update, or delete them.

import { AUTOMATION_RULE_FIELDS, toAutomationRule } from "./mappers";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, fieldsFor, scope, type TScope } from "./routes";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId";
const ADMIN = 20;
const MEMBER = 15;

const checkProjectRole = async (s: TScope, projectId: string, minRole: number) => {
  const membership = await one(
    s.copy,
    "SELECT role FROM project_members WHERE project_id = ? AND user_id = ?",
    projectId,
    s.me.id
  );
  const role = Number(membership?.role ?? 0);
  if (role < MEMBER) throw new EdgeHttpError(403, { detail: "Project membership required." });
  if (role < minRole)
    throw new EdgeHttpError(403, { detail: "Only project administrators can manage automation rules." });
  return role;
};

// Routes

route("GET", `${P}/automation-rules`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, MEMBER);
  const list = await rows(
    s.copy,
    "SELECT * FROM automation_rules WHERE project_id = ? ORDER BY created_at ASC",
    projectId!
  );
  return list.map(toAutomationRule);
});

route("POST", `${P}/automation-rules`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);

  const body = bodyOf(request.body);
  const fields = fieldsFor(body, AUTOMATION_RULE_FIELDS);
  const ruleId = context.newId();

  await write(context, s.copy, "automation_rule", "create", ruleId, {
    project_id: projectId!,
    ...fields,
  });

  const created = await one(s.copy, "SELECT * FROM automation_rules WHERE id = ?", ruleId);
  return created ? toAutomationRule(created) : notFound("automation_rule");
});

route("PATCH", `${P}/automation-rules/:ruleId`, async (request, context, { slug, projectId, ruleId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);

  const existing = await one(
    s.copy,
    "SELECT * FROM automation_rules WHERE id = ? AND project_id = ?",
    ruleId!,
    projectId!
  );
  if (!existing) return notFound("automation_rule");

  const body = bodyOf(request.body);
  const fields = fieldsFor(body, AUTOMATION_RULE_FIELDS);

  await write(context, s.copy, "automation_rule", "update", ruleId!, fields);
  const updated = await one(s.copy, "SELECT * FROM automation_rules WHERE id = ?", ruleId!);
  return updated ? toAutomationRule(updated) : notFound("automation_rule");
});

route("DELETE", `${P}/automation-rules/:ruleId`, async (_r, context, { slug, projectId, ruleId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);

  const existing = await one(
    s.copy,
    "SELECT * FROM automation_rules WHERE id = ? AND project_id = ?",
    ruleId!,
    projectId!
  );
  if (!existing) return notFound("automation_rule");

  await write(context, s.copy, "automation_rule", "delete", ruleId!, {});
  return { ok: true };
});

route("GET", `${P}/automation-runs`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, MEMBER);

  return context.api.automationRuns(slug!, projectId!);
});

route("GET", `${P}/digital-pm`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, MEMBER);
  return context.api.digitalPmState(slug!, projectId!);
});

route("PATCH", `${P}/digital-pm`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);
  return context.api.updateDigitalPm(slug!, projectId!, bodyOf(request.body));
});

route("POST", `${P}/digital-pm/run`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);
  return context.api.runDigitalPm(slug!, projectId!);
});

route("POST", `${P}/automations/ai-customize`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  await checkProjectRole(s, projectId!, ADMIN);
  const body = bodyOf(request.body);
  return context.api.aiCustomizeAutomation(slug!, projectId!, {
    command: String(body.command ?? ""),
    existingRule:
      body.existingRule && typeof body.existingRule === "object"
        ? (body.existingRule as Parameters<typeof context.api.aiCustomizeAutomation>[2]["existingRule"])
        : null,
  });
});
