import assert from "node:assert/strict";
import test from "node:test";
import { agileViewParams, getAgileView } from "../../apps/web/helpers/agile-navigation.ts";

test("each sidebar destination opens its view after a fresh navigation", () => {
  for (const view of ["backlog", "board", "sprints", "reports", "activity", "wiki", "archive", "settings"]) {
    assert.equal(getAgileView(new URLSearchParams(`view=${view}`)), view);
  }
});

test("old wiki bookmarks open Wiki, while invalid or absent views open Backlog", () => {
  assert.equal(getAgileView(new URLSearchParams("wiki=project-guide")), "wiki");
  assert.equal(getAgileView(new URLSearchParams("view=unsupported")), "backlog");
  assert.equal(getAgileView(new URLSearchParams()), "backlog");
});

test("leaving Wiki removes its document selection, preserves unrelated parameters, and supports history", () => {
  const original = new URLSearchParams("wiki=guide&filter=mine");
  const board = agileViewParams(original, "board");
  assert.equal(getAgileView(board), "board");
  assert.equal(board.get("filter"), "mine");
  assert.equal(board.has("wiki"), false);
  assert.equal(getAgileView(original), "wiki");
  const reports = agileViewParams(board, "reports");
  assert.equal(getAgileView(reports), "reports");
  assert.equal(getAgileView(board), "board");
});
