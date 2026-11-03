// Vercel project configuration for the Qwertyqas front ends (compiled by the Vercel CLI/build).
// See deploy/README.md for the project settings and environment variables it expects.
//
// The browser only ever talks to this Vercel domain. /api, /auth and /spaces are proxied to the
// backend, so Django's session and CSRF cookies are first-party for this domain. WebSockets
// cannot be proxied by rewrites; the live editor connects to VITE_LIVE_BASE_URL directly.

const backendOrigin = (process.env.BACKEND_ORIGIN ?? "").replace(/\/+$/, "");
if (!/^https:\/\/[^/]+$/.test(backendOrigin)) {
  throw new Error("Set BACKEND_ORIGIN to the backend's https:// origin, e.g. https://api.example.com");
}

// Responses that depend on the signed-in user must never be cached by Vercel's CDN.
// External rewrites are cached by default for projects created after 2026-04-06.
const noProxyCache = [
  { key: "x-vercel-enable-rewrite-caching", value: "0" },
  { key: "CDN-Cache-Control", value: "no-store" },
];

const immutableAssets = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

const config = {
  framework: null,
  installCommand: "pnpm install --frozen-lockfile",
  buildCommand: "node deploy/vercel/build.mjs",
  outputDirectory: "deploy/vercel/output",

  redirects: [{ source: "/god-mode", destination: "/god-mode/", permanent: true }],

  // Filesystem matches (hashed assets, index.html) are served before these rewrites apply.
  rewrites: [
    { source: "/api/:path*", destination: `${backendOrigin}/api/:path*` },
    { source: "/auth/:path*", destination: `${backendOrigin}/auth/:path*` },
    { source: "/spaces", destination: `${backendOrigin}/spaces/` },
    { source: "/spaces/:path*", destination: `${backendOrigin}/spaces/:path*` },
    { source: "/god-mode/:path*", destination: "/god-mode/index.html" },
    { source: "/:path*", destination: "/index.html" },
  ],

  headers: [
    {
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=63072000" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
    { source: "/api/:path*", headers: noProxyCache },
    { source: "/auth/:path*", headers: noProxyCache },
    { source: "/spaces", headers: noProxyCache },
    { source: "/spaces/:path*", headers: noProxyCache },
    { source: "/assets/:path*", headers: immutableAssets },
    { source: "/god-mode/assets/:path*", headers: immutableAssets },
  ],
};

export default config;
