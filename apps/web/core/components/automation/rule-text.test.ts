// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { ACTIONS, actionFor, agentRefusal, conditionFor, CONDITIONS, describeRule } from "./rule-text";

describe("describeRule", () => {
  it("reads as one sentence, with several conditions and actions joined by “and”", () => {
    const rule = {
      trigger: { event: "work_item_created" },
      conditions: [{ type: "label_name", value: "bug" }, { type: "unassigned" }],
      actions: [
        { action: "set_priority", value: "high" },
        { action: "assign", user_id: "u1" },
        { action: "add_comment", comment: "On it" },
      ],
    };
    expect(describeRule(rule, "u1")).toBe(
      "When a work item is created, if it has a “bug” label and nobody is assigned: set priority to high, assign it to you and comment “On it”."
    );
    expect(describeRule(rule, "u2")).toContain("assign it to a member");
  });

  it("says what the agent is asked, and why it did not start", () => {
    const actions = actionFor("agent", "Sort this", "u1", { model: "m", effort: "low" });
    expect(describeRule({ trigger: { event: "comment_added" }, conditions: [], actions }, "u1")).toBe(
      "When someone comments: ask the AI agent “Sort this”."
    );
    expect(agentRefusal('[{"action":"ask_agent","refused":"ai_key_missing"}]')).toBe("no AI key");
    expect(agentRefusal('[{"action":"ask_agent","target":"x"}]')).toBe("");
    expect(agentRefusal('[{"action":"notify","refused":"receiver_cannot_see_work_item"}]')).toBe("");
  });

  it("leaves out the “if” when there is no condition", () => {
    expect(
      describeRule({ trigger: { event: "comment_added" }, conditions: [], actions: [{ action: "archive_item" }] }, "")
    ).toBe("When someone comments: archive it.");
  });

  it("has a rule part for every choice the builder offers", () => {
    for (const key of Object.keys(CONDITIONS)) expect(conditionFor(key, 7)).toHaveLength(key === "none" ? 0 : 1);
    for (const key of Object.keys(ACTIONS)) expect(actionFor(key, "Hi", "u1")).toHaveLength(1);
  });
});
