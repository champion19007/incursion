import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  platform: "neutral",
  exports: true,
  // The built file loads ./locales/<language>/<namespace>.json (src/load-locale.ts).
  copy: [{ from: "src/locales", to: "dist/locales" }],
});
