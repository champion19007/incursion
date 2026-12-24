// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { hostName, inScope, lanesOf, reference, turnOf, type TListedReview, type TReviewer } from "./reviews";

const review = (
  id: string,
  fields: Partial<TListedReview> = {},
  reviewers: [string, TReviewer["state"]][] = []
): TListedReview => ({
  id,
  project_id: "p",
  provider: "github",
  repository: "acme/shop",
  number: "7",
  title: id,
  url: "https://github.com/acme/shop/pull/7",
  status: "open",
  draft: false,
  author: "bob",
  author_avatar: "",
  head: "a",
  base: "main",
  additions: null,
  deletions: null,
  files: null,
  reviewers: reviewers.map(([name, state]) => ({ name, state, avatar: "" })),
  checks: [],
  work_item_keys: [],
  opened_at: 0,
  changed_at: 0,
  ...fields,
});
const ids = (reviews: TListedReview[]) => reviews.map((r) => r.id);
const me = { github: "alice" };
const check = (state: "passed" | "failed" | "running") => ({ name: state, state });

describe("reviews", () => {
  it("says what is yours to do, by your name on that code host only", () => {
    expect(turnOf(review("asked", {}, [["Alice", "pending"]]), me)).toBe("Review it");
    expect(turnOf(review("same name elsewhere", { provider: "gitlab" }, [["alice", "pending"]]), me)).toBeUndefined();
    expect(turnOf(review("answered", {}, [["alice", "approved"]]), me)).toBeUndefined();
    expect(turnOf(review("merged since", { status: "merged" }, [["alice", "pending"]]), me)).toBeUndefined();
    const mine = (fields: Partial<TListedReview>, state: TReviewer["state"]) =>
      turnOf(review("mine", { author: "ALICE", ...fields }, [["bob", state]]), me);
    expect(mine({}, "changes")).toBe("Make the changes");
    expect(mine({}, "pending")).toBeUndefined();
    expect(mine({}, "approved")).toBe("Merge it");
    expect(mine({ checks: [check("passed"), check("running")] }, "approved")).toBeUndefined();
    expect(mine({ checks: [check("failed"), check("passed")] }, "approved")).toBe("Fix the checks");
    expect(mine({ draft: true }, "approved")).toBeUndefined();
  });

  it("puts each one in the lane where it stands", () => {
    const all = [
      review("new"),
      review("mixed", {}, [
        ["cara", "approved"],
        ["dan", "changes"],
      ]),
      review("half", {}, [
        ["cara", "approved"],
        ["dan", "pending"],
      ]),
      review("ok", { author: "alice" }, [["cara", "approved"]]),
      review("merged", { status: "merged" }),
      review("closed", { status: "closed" }),
    ];
    expect(lanesOf(all).map((lane) => ids(lane.reviews))).toEqual([
      ["new", "half"],
      ["mixed"],
      ["ok"],
      ["merged", "closed"],
    ]);
    expect(lanesOf([review("d", { draft: true })])[0]).toMatchObject({ title: "Drafts" });
    expect(ids(inScope(all, "mine", me))).toEqual(["ok"]);
    expect(ids(inScope(all, "turn", me))).toEqual(["ok"]);
    expect(inScope(all, "mine", {})).toEqual([]);
  });

  it("names a merge request as its host does", () => {
    expect(reference(review("x", { provider: "gitlab" }))).toBe("acme/shop !7");
    expect(hostName(review("x", { provider: "gogs", url: "https://git.acme.dev/acme/shop/pulls/7" }))).toBe(
      "git.acme.dev"
    );
  });
});
