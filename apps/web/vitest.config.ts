import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit tests for framework-free modules (no React Router plugin, no browser).
export default defineConfig({
  test: {
    environment: "node",
    include: ["core/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./core"),
    },
  },
});
