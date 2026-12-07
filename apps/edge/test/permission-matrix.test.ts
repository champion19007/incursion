// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
/* oxlint-disable no-await-in-loop -- each case runs its operations in order */

// Every role against every kind of project data and every action (sync/model.ts prepare, rules in
// workspace/permissions.ts). Each row under test is made by the plain project member, so "creator"
// and "project admin" are different people. Denied means a 403, or a 404 for something the person
// cannot see.

import { describe, expect, it } from "vitest";
import type { TCommitResult } from "../src/workspace/sync/engine";
import type { TEntity } from "../src/workspace/sync/types";
import type { TTestUser } from "./helpers";
import { expectCommitted, op, setupProject, uuid } from "./sync-helpers";

type TWho = "projectAdmin" | "projectMember" | "guest" | "outsider" | "workspaceAdmin";
const EVERYONE: TWho[] = ["projectAdmin", "projectMember", "guest", "outsider", "workspaceAdmin"];
type TProject = Awaited<ReturnType<typeof setupProject>>;

type TCase = {
  entity: TEntity;
  /** Fields to create one, given the project and a work item made by the project member. */
  create: (p: TProject, itemId: string, otherItemId: string) => Record<string, unknown>;
  update?: Record<string, unknown>;
  /** Who may create, update and delete one (made by the project member for update and delete). */
  allowed: { create: TWho[]; update?: TWho[]; delete: TWho[] };
  /** Rows the project member cannot make (estimates): made by the project admin instead. */
  madeBy?: TWho;
};

const CASES: TCase[] = [
  {
    entity: "cycle",
    create: (p) => ({ project_id: p.projectId, name: "Sprint" }),
    update: { name: "Renamed" },
    allowed: {
      create: ["projectAdmin", "projectMember"],
      update: ["projectAdmin", "projectMember"],
      delete: ["projectAdmin", "projectMember"],
    },
  },
  {
    entity: "module",
    create: (p) => ({ project_id: p.projectId, name: "Module" }),
    update: { name: "Renamed" },
    allowed: {
      create: ["projectAdmin", "projectMember"],
      update: ["projectAdmin", "projectMember"],
      delete: ["projectAdmin", "projectMember"],
    },
  },
  {
    entity: "section",
    create: (p) => ({ project_id: p.projectId, name: "Section" }),
    update: { name: "Renamed" },
    allowed: {
      create: ["projectAdmin", "projectMember"],
      update: ["projectAdmin", "projectMember"],
      delete: ["projectAdmin", "projectMember"],
    },
  },
  {
    entity: "view",
    create: (p) => ({ project_id: p.projectId, name: "My view" }),
    update: { name: "Renamed" },
    allowed: {
      create: ["projectAdmin", "projectMember", "guest"],
      update: ["projectMember"],
      delete: ["projectAdmin", "projectMember"],
    },
  },
  {
    entity: "estimate",
    madeBy: "projectAdmin",
    create: (p) => ({ project_id: p.projectId, name: "Points", type: "points" }),
    update: { name: "Renamed" },
    allowed: {
      create: ["projectAdmin", "workspaceAdmin"],
      update: ["projectAdmin", "workspaceAdmin"],
      delete: ["projectAdmin", "workspaceAdmin"],
    },
  },
  {
    entity: "page",
    create: (p) => ({ project_id: p.projectId, name: "Doc" }),
    allowed: { create: ["projectAdmin", "projectMember"], delete: [] },
  },
  {
    entity: "work_item_link",
    create: (_p, itemId) => ({ work_item_id: itemId, url: "https://example.com/spec" }),
    update: { url: "https://example.com/v2" },
    allowed: {
      create: ["projectAdmin", "projectMember"],
      update: ["projectAdmin", "projectMember"],
      delete: ["projectAdmin", "projectMember"],
    },
  },
  {
    entity: "work_item_relation",
    create: (_p, itemId, otherItemId) => ({
      work_item_id: itemId,
      related_id: otherItemId,
      relation_type: "relates_to",
    }),
    allowed: { create: ["projectAdmin", "projectMember"], delete: ["projectAdmin", "projectMember"] },
  },
  {
    entity: "reaction",
    create: (_p, itemId) => ({ work_item_id: itemId, reaction: "👍" }),
    // Only the person who reacted removes their reaction.
    allowed: { create: ["projectAdmin", "projectMember"], delete: ["projectMember"] },
  },
  {
    entity: "work_item_subscription",
    create: (_p, itemId) => ({ work_item_id: itemId, subscribed: true }),
    update: { subscribed: false },
    // Each person follows or stops following for themselves.
    allowed: {
      create: ["projectAdmin", "projectMember"],
      update: ["projectMember"],
      delete: ["projectMember"],
    },
  },
];

const people = (p: TProject): Record<TWho, TTestUser> => ({
  projectAdmin: p.member,
  projectMember: p.member2,
  guest: p.guest,
  outsider: p.outsider,
  workspaceAdmin: p.admin,
});

const outcome = (result: TCommitResult) =>
  result.kind === "committed"
    ? "allowed"
    : result.kind === "rejected" && (result.status === 403 || result.status === 404)
      ? "denied"
      : `unexpected ${JSON.stringify(result)}`;

/** Runs every case and returns "entity action who: allowed|denied" lines, to compare in one go. */
const runMatrix = async (p: TProject, cases: TCase[]) => {
  const who = people(p);
  const lines: string[] = [];
  for (const c of cases) {
    for (const actor of EVERYONE) {
      // Fresh work items per attempt, so duplicates (one reaction per person) never interfere.
      const itemId = (await p.createItem(p.member2)).itemId;
      const otherItemId = (await p.createItem(p.member2)).itemId;
      const fields = c.create(p, itemId, otherItemId);
      lines.push(
        `${c.entity} create ${actor}: ${outcome(await p.run(who[actor], op(c.entity, "create", uuid(), fields)))}`
      );

      for (const type of ["update", "delete"] as const) {
        if (type === "update" && !c.update) continue;
        if (type === "delete" && c.allowed.delete.length === 0) continue;
        const rowId = uuid();
        const made = await p.run(
          who[c.madeBy ?? "projectMember"],
          op(c.entity, "create", rowId, c.create(p, (await p.createItem(p.member2)).itemId, otherItemId))
        );
        expectCommitted(made);
        const result = await p.run(who[actor], op(c.entity, type, rowId, type === "update" ? c.update : {}));
        lines.push(`${c.entity} ${type} ${actor}: ${outcome(result)}`);
      }
    }
  }
  return lines;
};

const expected = (cases: TCase[]) => {
  const lines: string[] = [];
  for (const c of cases) {
    for (const actor of EVERYONE) {
      const verdict = (list: TWho[] | undefined) => (list?.includes(actor) ? "allowed" : "denied");
      lines.push(`${c.entity} create ${actor}: ${verdict(c.allowed.create)}`);
      if (c.update) lines.push(`${c.entity} update ${actor}: ${verdict(c.allowed.update)}`);
      if (c.allowed.delete.length) lines.push(`${c.entity} delete ${actor}: ${verdict(c.allowed.delete)}`);
    }
  }
  return lines;
};

describe("permission matrix: role x data x action", () => {
  it("allows and refuses exactly as the rules say", async () => {
    const p = await setupProject();
    expect(await runMatrix(p, CASES)).toEqual(expected(CASES));
  }, 120_000);

  it("lets guests react to and follow anyone's work item once the project shows them everything", async () => {
    const p = await setupProject();
    expectCommitted(await p.run(p.member, op("project", "update", p.projectId, { guest_view_all_features: true })));
    const visible: TCase[] = [];
    for (const c of CASES) {
      if (c.entity !== "reaction" && c.entity !== "work_item_subscription") continue;
      visible.push(
        Object.assign({}, c, { allowed: Object.assign({}, c.allowed, { create: c.allowed.create.concat("guest") }) })
      );
    }
    // Seeing more does not let a guest change shared things: links and relations stay member-only.
    const stillMemberOnly = CASES.filter((c) => c.entity === "work_item_link" || c.entity === "work_item_relation");
    const cases = [...visible, ...stillMemberOnly];
    expect(await runMatrix(p, cases)).toEqual(expected(cases));
  }, 120_000);
});
