// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// A description edited offline while someone else edited it too: both texts stay.

import { expect, it } from "vitest";
import { expectCommitted, op, setupProject } from "./sync-helpers";

it("keeps a colleague's newer description above one written offline, once", async () => {
  const p = await setupProject();
  const { itemId } = await p.createItem(p.member, { description_html: "<p>Start</p>" });
  const seqNow = async () => Number((await p.sql("SELECT max(seq) AS seq FROM oplog"))[0]!.seq);
  const stored = async () =>
    String((await p.sql("SELECT description_html FROM work_items WHERE id = ?", itemId))[0]!.description_html);
  const write = (actor: typeof p.member, html: string, baseSeq?: number) =>
    p.run(actor, {
      ...op("work_item", "update", itemId, { description_html: html }),
      ...(baseSeq === undefined ? {} : { baseSeq }),
    });

  const offlineSince = await seqNow();
  expectCommitted(await write(p.member2, "<p>Hers</p>", offlineSince));
  // Two saves made offline arrive one after the other.
  expectCommitted(await write(p.member, "<p>Mine</p>", offlineSince));
  expectCommitted(await write(p.member, "<p>Mine, longer</p>", offlineSince));
  const both = await stored();
  expect(both.startsWith("<p>Hers</p>")).toBe(true);
  expect(both.endsWith("<p>Mine, longer</p>")).toBe(true);
  expect(both.match(/Mine/g)).toHaveLength(1);

  // Having seen that, an edit replaces the text as usual; so does one from a client that does not say what it saw.
  expectCommitted(await write(p.member2, "<p>Tidied</p>", await seqNow()));
  expect(await stored()).toBe("<p>Tidied</p>");
  expectCommitted(await write(p.member, "<p>Script</p>"));
  expect(await stored()).toBe("<p>Script</p>");
});
