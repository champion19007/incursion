import { describe, expect, it } from "vitest";
import { scriptPolicy } from "./script-policy.mjs";

describe("scriptPolicy", () => {
  it("allows the pages' own inline scripts by fingerprint, each once, and no others", () => {
    const page = '<script>alert(1)</script><script type="module" src="/a.js"></script>';
    const policy = scriptPolicy([page, page]);
    expect(policy).toBe(
      "script-src 'self' 'wasm-unsafe-eval' 'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='; object-src 'none'; base-uri 'self'"
    );
    expect(policy).not.toContain("unsafe-inline");
  });
});
