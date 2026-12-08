// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/* oxlint-disable no-await-in-loop -- operations must be committed in order */
// Boards and cards (Phase 4): Django's rules from app/views/board.py and
// app/serializers/board.py, one test per rule.

import { describe, expect, it } from "vitest";
import type { TTestUser } from "./helpers";
import { expectCommitted, expectRejected, op, setupProject, uuid } from "./sync-helpers";

type TProject = Awaited<ReturnType<typeof setupProject>>;

const addBoard = async (p: TProject, actor: TTestUser, fields: Record<string, unknown> = {}) => {
  const boardId = uuid();
  const result = await p.run(
    actor,
    op("board", "create", boardId, { project_id: p.projectId, name: "Ops", ...fields })
  );
  return { boardId, result };
};

const addCard = async (p: TProject, actor: TTestUser, boardId: string, fields: Record<string, unknown> = {}) => {
  const cardId = uuid();
  const result = await p.run(
    actor,
    op("board_card", "create", cardId, { board_id: boardId, title: "Card", ...fields })
  );
  return { cardId, result };
};

describe("boards", () => {
  it("project admins and members add boards, which take a template's fields", async () => {
    const p = await setupProject();
    const { result } = await addBoard(p, p.member2);
    const fields = expectCommitted(result).ops[0]!.op.fields;
    expect(fields.template).toBe("kanban");
    expect(JSON.parse(String(fields.fields)).map((f: { id: string }) => f.id)).toEqual([
      "status",
      "priority",
      "due_date",
    ]);
    const swot = expectCommitted((await addBoard(p, p.member, { template: "swot" })).result);
    expect(JSON.parse(String(swot.ops[0]!.op.fields.fields))[0]).toMatchObject({ id: "quadrant", type: "select" });
    expectRejected((await addBoard(p, p.guest)).result, 403, "member_required");
    expectRejected((await addBoard(p, p.outsider)).result, 403, "not_a_project_member");
    expectRejected((await addBoard(p, p.member, { template: "other" })).result, 400, "invalid_field");
  });

  it("only the creator or a project admin edits a board; nobody deletes one", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member);
    expectRejected(
      await p.run(p.member2, op("board", "update", boardId, { name: "Mine" })),
      403,
      "admin_or_creator_required"
    );
    expectCommitted(await p.run(p.member, op("board", "update", boardId, { is_archived: true })));
    expectRejected(await p.run(p.member, op("board", "delete", boardId)), 400, "archive_instead");
    expectRejected(await p.run(p.member, op("board", "update", boardId, { template: "swot" })), 400, "invalid_field");
  });

  it("checks field definitions and keeps existing fields, types and options", async () => {
    const p = await setupProject();
    const bad = [
      [{ id: "Status", name: "Status", type: "text" }],
      [{ id: "size", name: "Size", type: "select", options: [] }],
      [{ id: "size", name: "Size", type: "select", options: ["S", "S"] }],
      [{ id: "size", name: "Size", type: "text", options: ["S"] }],
      [
        { id: "size", name: "Size", type: "text" },
        { id: "size", name: "Again", type: "text" },
      ],
      Array.from({ length: 21 }, (_, n) => ({ id: `f${n}`, name: "F", type: "text" })),
    ];
    for (const fields of bad) {
      expectRejected((await addBoard(p, p.member, { fields })).result, 400, "invalid_field");
    }
    const size = { id: "size", name: "Size", type: "select", options: ["S", "M"] };
    const { boardId } = await addBoard(p, p.member, { fields: [size] });
    const update = (fields: unknown[]) => p.run(p.member, op("board", "update", boardId, { fields }));
    expectRejected(await update([]), 400, "invalid_field");
    expectRejected(await update([{ ...size, type: "text", options: undefined }]), 400, "invalid_field");
    expectRejected(await update([{ ...size, options: ["S"] }]), 400, "invalid_field");
    // Renaming, adding options and adding fields are fine.
    expectCommitted(
      await update([
        { ...size, name: "T-shirt size", options: ["S", "M", "L"] },
        { id: "notes", name: "Notes", type: "text" },
      ])
    );
  });
});

describe("cards", () => {
  it("values must fit the board's fields; empty values are dropped", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member);
    for (const properties of [{ status: "Shipped" }, { due_date: "soon" }, { unknown: "x" }, { priority: 3 }]) {
      expectRejected((await addCard(p, p.member2, boardId, { properties })).result, 400, "invalid_field");
    }
    const { result } = await addCard(p, p.member2, boardId, {
      properties: { status: "Inbox", priority: "", due_date: "2026-12-01" },
    });
    expect(JSON.parse(String(expectCommitted(result).ops[0]!.op.fields.properties))).toEqual({
      status: "Inbox",
      due_date: "2026-12-01",
    });
  });

  it("checks number, checkbox and text values", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member, {
      fields: [
        { id: "points", name: "Points", type: "number" },
        { id: "done", name: "Done", type: "checkbox" },
        { id: "owner", name: "Owner", type: "text" },
      ],
    });
    for (const properties of [{ points: "3" }, { points: 2e12 }, { done: "yes" }, { owner: "x".repeat(2001) }]) {
      expectRejected((await addCard(p, p.member, boardId, { properties })).result, 400, "invalid_field");
    }
    expectCommitted(
      (await addCard(p, p.member, boardId, { properties: { points: 3.5, done: true, owner: "Ana" } })).result
    );
  });

  it("only the card's creator or a project admin edits it; the board's creator does not", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member2);
    const { cardId } = await addCard(p, p.member, boardId);
    const { cardId: own } = await addCard(p, p.member2, boardId);
    expectRejected(
      await p.run(p.member2, op("board_card", "update", cardId, { title: "Taken" })),
      403,
      "admin_or_creator_required"
    );
    expectCommitted(await p.run(p.member2, op("board_card", "update", own, { title: "Mine" })));
    expectCommitted(await p.run(p.member, op("board_card", "update", own, { is_archived: true })));
    expectRejected(await p.run(p.member, op("board_card", "delete", own)), 400, "archive_instead");
  });

  it("an archived board's cards are frozen until it is restored", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member);
    const { cardId } = await addCard(p, p.member, boardId);
    expectCommitted(await p.run(p.member, op("board", "update", boardId, { is_archived: true })));
    expectRejected((await addCard(p, p.member, boardId)).result, 400, "board_archived");
    expectRejected(await p.run(p.member, op("board_card", "update", cardId, { title: "x" })), 400, "board_archived");
    expectCommitted(await p.run(p.member, op("board", "update", boardId, { is_archived: false })));
    expectCommitted(await p.run(p.member, op("board_card", "update", cardId, { title: "x" })));
  });

  it("link to work items of the project, and lose the link when the item is deleted", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member);
    expectRejected((await addCard(p, p.member, boardId, { work_item_id: uuid() })).result, 400, "invalid_field");
    const { itemId } = await p.createItem(p.member);
    expectCommitted((await addCard(p, p.member, boardId, { work_item_id: itemId })).result);
    expectCommitted(await p.run(p.member, op("work_item", "delete", itemId)));
    expect(await p.sql("SELECT work_item_id FROM board_cards")).toEqual([{ work_item_id: null }]);
  });

  it("guests and outsiders never see boards or cards", async () => {
    const p = await setupProject();
    const { boardId } = await addBoard(p, p.member);
    await addCard(p, p.member, boardId);
    for (const [user, count] of [
      [p.member2, 1],
      [p.guest, 0],
      [p.outsider, 0],
    ] as const) {
      const snapshot = await p.snapshot(user);
      if (!snapshot.ok) throw new Error("snapshot failed");
      expect([snapshot.value.entities.board?.length, snapshot.value.entities.board_card?.length]).toEqual([
        count,
        count,
      ]);
    }
  });
});
