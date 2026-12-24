import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit tests for framework-free modules (no React Router plugin, no browser).
export default defineConfig({
  test: {
    environment: "node",
    include: ["core/**/*.test.ts", "*.test.mjs"],
    // Each route test builds a local SQLite copy; under a full parallel run the 5 s default times
    // out at random. A real hang still fails, just later.
    testTimeout: 20_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./core"),
    },
  },
});
