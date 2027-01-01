/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { expect, it, vi } from "vitest";
import type { ICycle } from "@incursion/types";
import { CycleStore } from "./cycle.store";

it("keeps the active cycle's chart data when the cycle list is loaded again", async () => {
  const store = new CycleStore({} as ConstructorParameters<typeof CycleStore>[0]);
  const distribution = { completion_chart: {}, assignees: [], labels: [] };
  store.cycleMap = { c1: { id: "c1", name: "Old", distribution } as unknown as ICycle };
  vi.spyOn(store.cycleService, "getCyclesWithParams").mockResolvedValue([{ id: "c1", name: "New" } as ICycle]);

  await store.fetchAllCycles("demo", "p1");

  expect(store.cycleMap.c1).toMatchObject({ name: "New", distribution });
});
