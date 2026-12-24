import { createHash } from "node:crypto";

/**
 * The Content-Security-Policy for the built pages: only the app's own script files run, and the inline
 * scripts these pages came with. Text that slips into a page as HTML can then not run as code.
 */
export const scriptPolicy = (pages) => {
  const inline = pages.flatMap((html) =>
    [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].flatMap(([, attributes, code]) =>
      /\ssrc=/.test(attributes) ? [] : [`'sha256-${createHash("sha256").update(code).digest("base64")}'`]
    )
  );
  // Only when the session recorder is turned on for this build (app/root.tsx).
  const recorder = pages.some((html) => html.includes("www.clarity.ms/tag/")) ? ["https://*.clarity.ms"] : [];
  // WebAssembly is the local database (SQLite) and the PDF export.
  const scripts = ["'self'", "'wasm-unsafe-eval'", ...new Set(inline), ...recorder];
  return `script-src ${scripts.join(" ")}; object-src 'none'; base-uri 'self'`;
};
