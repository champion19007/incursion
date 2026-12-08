// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { SESSION_SECRET: "test-session-secret-0123456789abcdef0123456789", MAIL_MODE: "capture" },
      },
    }),
  ],
  test: { include: ["*.test.ts"] },
});
