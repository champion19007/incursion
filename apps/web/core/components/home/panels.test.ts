/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_PANELS, homeLayout, parsePanels, togglePanel } from "./panels";

describe("parsePanels", () => {
  it("shows the four My work panels when nothing is saved", () => {
    expect(parsePanels(null)).toEqual(["open_work", "checklist", "upcoming_due", "activity"]);
    expect(parsePanels("not json")).toEqual(DEFAULT_PANELS);
    expect(parsePanels('{"a":1}')).toEqual(DEFAULT_PANELS);
  });

  it("keeps known panels in panel order and drops unknown ones", () => {
    expect(parsePanels('["stickies","gone","open_work"]')).toEqual(["open_work", "stickies"]);
    expect(parsePanels("[]")).toEqual([]);
  });
});

describe("togglePanel", () => {
  it("hides a shown panel and shows a hidden one in its place", () => {
    expect(togglePanel(["open_work", "activity"], "activity")).toEqual(["open_work"]);
    expect(togglePanel(["open_work", "activity"], "checklist")).toEqual(["open_work", "checklist", "activity"]);
  });
});

describe("homeLayout", () => {
  it("lays the default out like Shortcut: open work, checklist over due dates, then Activity", () => {
    expect(homeLayout(DEFAULT_PANELS)).toEqual({
      gettingStarted: false,
      columns: [["open_work"], ["checklist", "upcoming_due"]],
      activity: true,
      columnCount: 3,
    });
  });

  it("puts the optional panels under the My work panels", () => {
    const layout = homeLayout(["open_work", "checklist", "quick_links", "recents", "stickies"]);
    expect(layout.columns).toEqual([
      ["open_work", "quick_links", "stickies"],
      ["checklist", "recents"],
    ]);
    expect(layout.columnCount).toBe(2);
  });

  it("uses two columns when Activity is hidden and one preferred column is empty", () => {
    expect(homeLayout(["checklist", "upcoming_due", "recents"]).columns).toEqual([
      ["checklist", "upcoming_due"],
      ["recents"],
    ]);
  });

  it("keeps a lone panel in one column, beside Activity when shown", () => {
    expect(homeLayout(["upcoming_due", "activity"])).toMatchObject({ columns: [["upcoming_due"]], columnCount: 2 });
    expect(homeLayout(["activity"])).toMatchObject({ columns: [], columnCount: 1 });
    expect(homeLayout([])).toMatchObject({ gettingStarted: false, columns: [], activity: false, columnCount: 0 });
  });
});
