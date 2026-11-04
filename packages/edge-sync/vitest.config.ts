// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // The end-to-end test starts the real Worker in workerd.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
