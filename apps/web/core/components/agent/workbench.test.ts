/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { choresTask } from "./tasks";
import { workbenchFor } from "./workbench";

describe("Workbench", () => {
  it("keeps chats apart by person and workspace, and counts those waiting for an answer", () => {
    const bench = workbenchFor("demo", "ann");
    expect(workbenchFor("demo", "ann")).toBe(bench);
    expect(workbenchFor("demo", "bo")).not.toBe(bench);

    const chat = bench.add("First", "openai");
    expect([chat.status, bench.waiting, bench.open]).toEqual(["done", 0, chat]);
    const approval = { kind: "approval" as const, calls: [{ id: "a", name: "x", input: {} }], decisions: {} };
    chat.entries.push(approval);
    expect([chat.status, bench.waiting]).toEqual(["waiting", 1]);

    // Handing over new work leaves the open chat in the list.
    bench.hand({ title: "Next", message: "Do it" });
    expect([bench.open, bench.chats.length]).toEqual([null, 1]);
    bench.remove(chat);
    expect(bench.chats).toEqual([]);
  });

  it("asks only for the chores that were picked", () => {
    const { message } = choresTask({ repository: "acme/shop", number: 7 }, ["checks", "reviewers"], "octo");
    expect(message).toContain("pull request 7 of acme/shop");
    expect(message.split("\n")).toHaveLength(3);
    expect(message).toContain("2. Ask these people for a review: octo");
    expect(message).not.toContain("merging");
  });
});
