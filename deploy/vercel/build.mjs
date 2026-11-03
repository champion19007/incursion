// Builds the static front ends for Vercel and assembles one output directory:
//   /            -> apps/web   (React Router SPA, ssr: false)
//   /god-mode/   -> apps/admin (React Router SPA, ssr: false)
// /api, /auth, /spaces and the live websocket are served by the backend (see vercel.ts).
import { spawnSync } from "node:child_process";
import { cp, mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const output = join(root, "deploy", "vercel", "output");

// Same-origin defaults: an empty API/admin/space base URL makes the client call
// relative paths on the Vercel domain, which vercel.ts rewrites to the backend.
const env = {
  NODE_OPTIONS: "--max-old-space-size=6144",
  ...process.env,
  VITE_API_BASE_URL: "",
  VITE_ADMIN_BASE_URL: "",
  VITE_ADMIN_BASE_PATH: "/god-mode",
  VITE_SPACE_BASE_URL: "",
  VITE_SPACE_BASE_PATH: "/spaces",
  VITE_LIVE_BASE_PATH: process.env.VITE_LIVE_BASE_PATH ?? "/live",
};

for (const name of ["VITE_WEB_BASE_URL", "VITE_LIVE_BASE_URL"]) {
  const value = env[name];
  if (!value) {
    console.warn(`warning: ${name} is not set; see deploy/README.md.`);
  } else if (process.env.VERCEL_ENV === "production" && !value.startsWith("https://")) {
    throw new Error(`${name} must be an https:// URL in production.`);
  }
}

const result = spawnSync("pnpm", ["turbo", "run", "build", "--filter=web", "--filter=admin"], {
  cwd: root,
  env,
  stdio: "inherit",
});
if (result.status !== 0) process.exit(result.status ?? 1);

const webClient = join(root, "apps", "web", "build-staging", "client");
const adminClient = join(root, "apps", "admin", "build", "client");
const entries = [webClient, adminClient].map((dir) => join(dir, "index.html"));
const entryStats = await Promise.all(entries.map((file) => stat(file).catch(() => null)));
entryStats.forEach((info, index) => {
  if (!info?.isFile()) throw new Error(`Missing ${entries[index]} after build.`);
});

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(webClient, output, { recursive: true });
await cp(adminClient, join(output, "god-mode"), { recursive: true });
console.log(`Vercel static output assembled in ${output}`);
