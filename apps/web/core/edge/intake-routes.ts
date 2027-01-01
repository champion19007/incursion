/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Intake (triage) on edge, from the synced copy. A request is a work item with an intake record:
// pending, declined or snoozed ones stay out of the project's lists (work-item-routes.ts OUT_OF_INTAKE)
// until someone accepts them. The screens address a request by its work item's id.
// Edge has no separate Triage state: requests use the project's default state.

import type { TRow } from "@incursion/edge-sync";
import { toState, WORK_ITEM_FIELDS } from "./mappers";
import { notFound, one, route, rows, write } from "./router";
import { bodyOf, fieldsFor, scope, type TScope } from "./scope";
import { createWorkItem, toItem, WORK_ITEM_SELECT } from "./work-item-routes";
import { EdgeHttpError } from "./session";

const P = "/api/workspaces/:slug/projects/:projectId";

const isoOrNull = (seconds: unknown) =>
  seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString();

const toRequest = async (s: TScope, intake: TRow, item: TRow) => {
  const duplicate = intake.duplicate_to
    ? await one(s.copy, "SELECT id, name, sequence_id, project_id FROM work_items WHERE id = ?", intake.duplicate_to)
    : undefined;
  return {
    id: String(intake.id),
    status: Number(intake.status),
    snoozed_till: isoOrNull(intake.snoozed_till),
    duplicate_to: intake.duplicate_to ? String(intake.duplicate_to) : undefined,
    source: String(intake.source),
    issue: toItem(item),
    created_by: String(intake.created_by),
    duplicate_issue_detail: duplicate
      ? {
          id: String(duplicate.id),
          name: String(duplicate.name),
          sequence_id: Number(duplicate.sequence_id),
          project_id: String(duplicate.project_id),
        }
      : undefined,
  };
};

const requestFor = async (s: TScope, workItemId: string) => {
  const intake = await one(s.copy, "SELECT * FROM intake_items WHERE work_item_id = ?", workItemId);
  const item = await one(s.copy, `${WORK_ITEM_SELECT} WHERE w.id = ?`, workItemId);
  if (!intake || !item) return notFound("intake_issue");
  return toRequest(s, intake, item);
};

const ORDER: Record<string, string> = {
  issue__created_at: "w.created_at",
  "-issue__created_at": "w.created_at DESC",
  issue__updated_at: "w.updated_at",
  "-issue__updated_at": "w.updated_at DESC",
  issue__sequence_id: "w.sequence_id",
  "-issue__sequence_id": "w.sequence_id DESC",
};

/** Requests are new work items: returns the project's Triage state (or default state if none). */
route("GET", `${P}/intake-state`, async (_r, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const state =
    (await one(s.copy, "SELECT * FROM states WHERE project_id = ? AND is_triage = 1", projectId)) ??
    (await one(s.copy, "SELECT * FROM states WHERE project_id = ? AND is_default = 1", projectId));
  return state ? toState(state, { workspaceId: s.workspace.id }) : notFound("state");
});

route("GET", `${P}/inbox-issues`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const statuses = String(request.params.status ?? "")
    .split(",")
    .map(Number)
    .filter((value) => [-2, -1, 0, 1, 2].includes(value));
  const order = ORDER[String(request.params.order_by ?? "")] ?? "w.created_at DESC";
  const found = await rows(
    s.copy,
    `SELECT i.id AS intake_id, i.status, i.snoozed_till, i.duplicate_to, i.source, i.created_by AS intake_by, w.*,
       s.state_group AS state_group, 0 AS sub_count
     FROM intake_items i JOIN work_items w ON w.id = i.work_item_id LEFT JOIN states s ON s.id = w.state_id
     WHERE i.project_id = ? ${statuses.length ? `AND i.status IN (${statuses.join(", ")})` : ""}
     ORDER BY ${order}, w.id`,
    projectId
  );
  const results = await Promise.all(
    found.map((row) =>
      toRequest(
        s,
        {
          id: row.intake_id,
          status: row.status,
          snoozed_till: row.snoozed_till,
          duplicate_to: row.duplicate_to,
          source: row.source,
          created_by: row.intake_by,
        },
        row
      )
    )
  );
  const perPage = Number(request.params.per_page) || results.length || 1;
  return {
    results,
    total_results: results.length,
    total_count: results.length,
    count: results.length,
    total_pages: 1,
    next_cursor: `${perPage}:1:0`,
    prev_cursor: `${perPage}:-1:1`,
    next_page_results: false,
    prev_page_results: false,
    extra_stats: null,
  };
});

/** Files a new request: the work item first, then its intake record, which hides it from lists. */
route("POST", `${P}/inbox-issues`, async (request, context, { slug, projectId }) => {
  const s = await scope(context, slug!);
  const body = bodyOf(request.body);
  const triage = await one(s.copy, "SELECT id FROM states WHERE project_id = ? AND is_triage = 1", projectId);
  const issue: Record<string, unknown> = { ...(body.issue as Record<string, unknown> | undefined) };
  if (triage && !issue.state_id) issue.state_id = triage.id;
  const workItemId = await createWorkItem(context, s, projectId!, issue);
  await write(context, s.copy, "intake_item", "create", context.newId(), {
    work_item_id: workItemId,
    source: typeof body.source === "string" ? body.source : "IN_APP",
  });
  return requestFor(s, workItemId);
});

route("GET", `${P}/inbox-issues/:workItemId`, async (_r, context, { slug, workItemId }) =>
  requestFor(await scope(context, slug!), workItemId!)
);

/** Triage (status, snooze, duplicate) or an edit to the request's work item. */
route("PATCH", `${P}/inbox-issues/:workItemId`, async (request, context, { slug, workItemId }) => {
  const s = await scope(context, slug!);
  const intake = await one(s.copy, "SELECT id FROM intake_items WHERE work_item_id = ?", workItemId);
  if (!intake) return notFound("intake_issue");
  const body = bodyOf(request.body);
  if (body.issue) {
    const fields = fieldsFor(body.issue, WORK_ITEM_FIELDS, ["id", "project_id", "workspace", "sequence_id"]);
    if (Object.keys(fields).length > 0) await write(context, s.copy, "work_item", "update", workItemId!, fields);
  } else if (Number(body.status) === 1) {
    // When accepted without explicit state, if the work item is in triage state, move it to default state
    const item = await one(s.copy, "SELECT state_id, project_id FROM work_items WHERE id = ?", workItemId);
    if (item) {
      const currentState = await one(s.copy, "SELECT is_triage FROM states WHERE id = ?", item.state_id);
      if (currentState?.is_triage === 1) {
        const defaultState = await one(
          s.copy,
          "SELECT id FROM states WHERE project_id = ? AND is_default = 1",
          item.project_id
        );
        if (defaultState) {
          await write(context, s.copy, "work_item", "update", workItemId!, { state_id: defaultState.id });
        }
      }
    }
  }
  const triage: Record<string, unknown> = {};
  if ("status" in body) triage.status = Number(body.status);
  if ("duplicate_to" in body) triage.duplicate_to = body.duplicate_to || null;
  if ("snoozed_till" in body) {
    const until = body.snoozed_till ? Date.parse(String(body.snoozed_till)) : null;
    if (until !== null && Number.isNaN(until)) throw new EdgeHttpError(400, { snoozed_till: ["Enter a valid date."] });
    triage.snoozed_till = until === null ? null : Math.floor(until / 1000);
  }
  if (Object.keys(triage).length > 0) await write(context, s.copy, "intake_item", "update", String(intake.id), triage);
  return requestFor(s, workItemId!);
});

/** Deleting a request deletes its work item. */
route("DELETE", `${P}/inbox-issues/:workItemId`, async (_r, context, { slug, workItemId }) => {
  const s = await scope(context, slug!);
  if (!(await one(s.copy, "SELECT 1 FROM intake_items WHERE work_item_id = ?", workItemId))) {
    return notFound("intake_issue");
  }
  await write(context, s.copy, "work_item", "delete", workItemId!);
  return null;
});
