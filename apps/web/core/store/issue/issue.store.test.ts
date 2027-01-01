// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { autorun } from "mobx";
import { expect, it, vi } from "vitest";
import type { TIssue } from "@incursion/types";
import { IssueStore } from "./issue.store";

vi.mock("@/lib/store-context", () => ({
  rootStore: { projectRoot: { project: { getProjectIdentifierById: () => "WEB" } } },
}));
vi.mock("@/services/issue", () => ({ IssueService: vi.fn() }));

const item = (n: number, fields: Partial<TIssue> = {}) =>
  ({ id: `item-${n}`, sequence_id: n, name: `Item ${n}`, assignee_ids: ["a", "b"], ...fields }) as TIssue;

it("redraws only the rows that changed when a list is loaded again", () => {
  const store = new IssueStore();
  const list = Array.from({ length: 300 }, (_, n) => item(n));
  store.addIssue(list);
  const drawn: string[] = [];
  const stops = list.map(({ id }) => autorun(() => drawn.push(`${id} ${store.getIssueById(id)?.assignee_ids.length}`)));
  drawn.length = 0;

  // The same list again, with one assignee fewer on one item.
  store.addIssue(list.map((_, n) => item(n, n === 7 ? { assignee_ids: ["a"] } : {})));
  expect(drawn).toEqual(["item-7 1"]);

  // Fields the store has and the new copy lacks are kept.
  store.addIssue([{ id: "item-7", name: "Renamed" } as TIssue]);
  expect(store.getIssueById("item-7")).toMatchObject({ name: "Renamed", sequence_id: 7, assignee_ids: ["a"] });
  for (const stop of stops) stop();
});
