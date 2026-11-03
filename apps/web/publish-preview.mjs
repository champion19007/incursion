import { cp, mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { replacePreviewIndex } from "./preview-publication.mjs";

const webDirectory = dirname(fileURLToPath(import.meta.url));
const staged = join(webDirectory, "build-staging", "client");
const served = join(webDirectory, "build", "client");
if (!(await stat(join(staged, "index.html"))).isFile()) throw new Error("Build the web client before publishing.");
await mkdir(served, { recursive: true });

// Retain previous hashed assets so already-open tabs can finish using their client build.
await cp(join(staged, "assets"), join(served, "assets"), { recursive: true, force: true });
await Promise.all(
  (await readdir(staged))
    .filter((name) => name !== "assets" && name !== "index.html")
    .map((name) => cp(join(staged, name), join(served, name), { recursive: true, force: true }))
);
await cp(join(staged, "index.html"), join(served, ".index-next.html"), { force: true });
const method = await replacePreviewIndex(join(served, ".index-next.html"), join(served, "index.html"));
if (method === "copy")
  process.stdout.write("Windows entry-file copy fallback used because a reader denied replacement.\n");
process.stdout.write("Local preview published; previous client assets retained.\n");
