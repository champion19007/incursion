// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { generateKeyPairSync } from "node:crypto";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Fresh RSA keys for each test run: base64 PKCS#8, which src/keys.ts reads like a PEM.
const testKey = () =>
  generateKeyPairSync("rsa", { modulusLength: 2048 })
    .privateKey.export({ type: "pkcs8", format: "der" })
    .toString("base64");

// The key pair push messages are signed with (docs/push-notifications.md).
const {
  x = "",
  y = "",
  d = "",
} = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
  format: "jwk",
});
const vapidPublicKey = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);

// Stands in for Incursion Pro (src/pro.ts): every workspace has every feature until end() is called.
const proService = `
  import { WorkerEntrypoint } from "cloudflare:workers";
  const FEATURES = ["sso", "scim", "audit_log", "sla", "ip_limits", "required_two_factor", "approvals", "workspace_roles", "central_rules"];
  const ended = new Set();
  const policies = new Map();
  const paidFor = new Map();
  const ok = (value) => ({ ok: true, value });
  export class Pro extends WorkerEntrypoint {
    end(id) { ended.add(id); }
    features(id) { return ended.has(id) ? [] : FEATURES; }
    policy(id) { return ok(policies.get(id) ?? { ip_ranges: [], require_two_factor: false }); }
    setPolicy(id, policy) { policies.set(id, policy); return ok(policy); }
    billing() { return { on: false, paying: false, plan: "enterprise", plans: [] }; }
    billingPage(id, plan, returnUrl, people) { return ok("https://pay.test/" + plan + "/" + people); }
    setPeople(id, people) { paidFor.set(id, people); }
    peopleOf(id) { return paidFor.get(id); }
    refusal(id, person) {
      const policy = policies.get(id);
      if (!policy || ended.has(id)) return null;
      if (policy.ip_ranges.length && !policy.ip_ranges.includes(person.ip)) return "ip_not_allowed";
      return policy.require_two_factor && !person.twoFactor ? "two_factor_setup_required" : null;
    }
  }
  export default { fetch: () => new Response(null, { status: 404 }) };
`;

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        workers: [{ name: "pro", modules: true, compatibilityDate: "2026-01-01", script: proService }],
        serviceBindings: { PRO: { name: "pro", entrypoint: "Pro" } },
        bindings: {
          // Test-only values; real secrets come from .dev.vars or `wrangler secret put`.
          SESSION_SECRET: "test-session-secret-0123456789abcdef0123456789",
          RSA_SIGNING_KEY: testKey(),
          RSA_SEALING_KEY: testKey(),
          VAPID_PUBLIC_KEY: vapidPublicKey.toString("base64url"),
          VAPID_PRIVATE_KEY: d,
          PROVISIONING_KEY: "test-provisioning-key-0123456789abcdef",
          MAIL_MODE: "capture",
          INBOUND_EMAIL_DOMAIN: "mail.example",
          PASSWORD_ITERATIONS: "1000",
          R2_ACCOUNT_ID: "test-account",
          R2_ACCESS_KEY_ID: "test-access-key",
          R2_SECRET_ACCESS_KEY: "test-secret-key",
          INSTANCE_ADMIN_EMAILS: " Listed-Admin@Example.com ,second-admin@example.com",
          GOOGLE_CLIENT_ID: "test-client.apps.googleusercontent.com",
          GOOGLE_CLIENT_SECRET: "test-google-secret",
          GITHUB_OAUTH_CLIENT_ID: "test-github-client",
          GITHUB_OAUTH_CLIENT_SECRET: "test-github-secret",
          GITLAB_OAUTH_CLIENT_ID: "test-gitlab-client",
          GITLAB_OAUTH_CLIENT_SECRET: "test-gitlab-secret",
          // Off, whatever a developer's .dev.vars says.
          SLACK_CLIENT_ID: "",
          DISCORD_CLIENT_ID: "",
          SLACK_APP_URL: "",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    // Each test sets up a whole workspace; under a full parallel run the 5 s default times out at
    // random. A real hang still fails, just later.
    testTimeout: 20_000,
  },
});
