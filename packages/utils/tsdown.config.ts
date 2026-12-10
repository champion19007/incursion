import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/index.ts", markdown: "src/editor/markdown-parser/index.ts" },
  format: ["esm"],
  dts: true,
  platform: "neutral",
  exports: true,
});
