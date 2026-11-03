import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { replacePreviewIndex } from "../../apps/web/preview-publication.mjs";

test("transient Windows locks retain the old entry until publication succeeds", async () => {
  const directory = await mkdtemp(join(tmpdir(), "qwertyqas-preview-"));
  const next = join(directory, "next.html");
  const index = join(directory, "index.html");
  try {
    await writeFile(next, "new build");
    await writeFile(index, "old build");
    let calls = 0;
    await replacePreviewIndex(next, index, {
      pause: async () => {},
      renameFile: async (...args) => {
        calls++;
        assert.equal(await readFile(index, "utf8"), "old build");
        if (calls < 3) throw Object.assign(new Error("Sharing violation"), { code: "EPERM" });
        await rename(...args);
      },
    });
    assert.equal(calls, 3);
    assert.equal(await readFile(index, "utf8"), "new build");
  } finally {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    assert.ok(basename(directory).startsWith("qwertyqas-preview-"));
    await rm(directory, { recursive: true, force: true });
  }
});

test("persistent locks stop retrying within a bound when fallback is disabled", async () => {
  let calls = 0;
  await assert.rejects(
    replacePreviewIndex("next", "index", {
      maxAttempts: 3,
      allowCopyFallback: false,
      pause: async () => {},
      renameFile: async () => {
        calls++;
        throw Object.assign(new Error("Busy"), { code: "EBUSY" });
      },
    }),
    { code: "EBUSY" }
  );
  assert.equal(calls, 3);
});

test("Windows readers that deny replacement can publish through the copy fallback", async () => {
  let copied;
  const method = await replacePreviewIndex("next.html", "index.html", {
    maxAttempts: 1,
    allowCopyFallback: true,
    renameFile: async () => {
      throw Object.assign(new Error("Sharing violation"), { code: "EPERM" });
    },
    copyIndex: async (...paths) => {
      copied = paths;
    },
  });
  assert.equal(method, "copy");
  assert.deepEqual(copied, ["next.html", "index.html"]);
});

test("missing build files fail immediately instead of being retried", async () => {
  let calls = 0;
  await assert.rejects(
    replacePreviewIndex("next", "index", {
      pause: async () => {},
      renameFile: async () => {
        calls++;
        throw Object.assign(new Error("Missing"), { code: "ENOENT" });
      },
    }),
    { code: "ENOENT" }
  );
  assert.equal(calls, 1);
});
