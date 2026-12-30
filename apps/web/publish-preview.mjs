import { cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { withEarlyFiles } from "./early-files.mjs";
import { replacePreviewIndex } from "./preview-publication.mjs";
import { scriptPolicy } from "./script-policy.mjs";

const webDirectory = dirname(fileURLToPath(import.meta.url));
const staged = join(webDirectory, "build-staging", "client");
const served = join(webDirectory, "build", "client");
if (!(await stat(join(staged, "index.html"))).isFile()) throw new Error("Build the web client before publishing.");
await mkdir(served, { recursive: true });

// Before the policy below, which has to allow this script too.
const start = join(staged, "index.html");
const manifest = (await readdir(join(staged, "assets"))).find((name) => /^manifest-.*\.js$/.test(name));
if (!manifest) throw new Error("The build has no route manifest.");
await writeFile(
  start,
  withEarlyFiles(await readFile(start, "utf8"), await readFile(join(staged, "assets", manifest), "utf8"))
);

// Which scripts may run is known only now: it names the inline scripts of these very pages.
const pages = (await readdir(staged, { recursive: true })).filter((name) => name.endsWith(".html"));
const policy = scriptPolicy(await Promise.all(pages.map((name) => readFile(join(staged, name), "utf8"))));
const headers = await readFile(join(staged, "_headers"), "utf8");
const open = "Content-Security-Policy: ";
if (!headers.includes(open)) throw new Error("public/_headers no longer sets a Content-Security-Policy.");
await writeFile(
  join(staged, "_headers"),
  headers.replace(open, () => `${open}${policy}; `)
);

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
