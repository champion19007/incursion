// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { AuthDO } from "./auth/auth-do";
import type { TCustomersService } from "./customers";
import type { TProService } from "./pro";
import type { WorkspaceDO } from "./workspace/workspace-do";

export interface Env {
  /** Global Durable Object: users, sessions, magic links, workspace membership index. */
  AUTH: DurableObjectNamespace<AuthDO>;
  /** One Durable Object (with its own SQLite database) per workspace. */
  WORKSPACE: DurableObjectNamespace<WorkspaceDO>;
  /** File storage. Browsers upload/download with signed URLs; bytes never pass through the Worker. */
  FILES: R2Bucket;
  /** Static web app (apps/web build). */
  ASSETS?: Fetcher;
  /** Customer requests (Incursion Pro), a Worker on the same account; without it the app has none (src/customers.ts). */
  CUSTOMERS?: TCustomersService;
  /** Incursion Pro's licenses and access rules, from the same service; without it every Pro feature is off (src/pro.ts). */
  PRO?: TProService;

  /** Public origin of the app, e.g. https://app.example.com (used for cookies, links, Origin checks). */
  APP_ORIGIN: string;
  /** Public source repository (AGPL-3.0 section 13). */
  SOURCE_URL: string;
  /**
   * Secret; at least 32 random bytes. Opens session tokens and sealed values made before the RSA
   * keys, and derives provider webhook secrets.
   */
  SESSION_SECRET: string;
  /** RSA private key (PKCS#8 PEM or JWK) that signs session tokens and webhooks. Secret; see src/keys.ts. */
  RSA_SIGNING_KEY: string;
  /** The signing key before the last rotation, so its tokens keep working until they expire. Secret. */
  RSA_SIGNING_KEY_PREVIOUS?: string;
  /** RSA private key (PKCS#8 PEM or JWK) that unwraps sealed secrets (seal.ts). Secret. */
  RSA_SEALING_KEY: string;
  /** The sealing key before the last rotation, so values sealed with it still open. Secret. */
  RSA_SEALING_KEY_PREVIOUS?: string;
  /**
   * Comma-separated email addresses that are instance admins, whoever signed up first (secret, so
   * the addresses are not in the repository). Applied when the auth object starts and on sign-up.
   */
  INSTANCE_ADMIN_EMAILS?: string;
  /** "1" allows self sign-up. */
  ALLOW_SIGNUP?: string;
  /** "1" lets a new Google-verified address create an account even when ALLOW_SIGNUP is off. */
  ALLOW_GOOGLE_SIGNUP?: string;
  /** "resend" or "gmail" sends email, "console" logs it (local dev), "capture" keeps it for tests. */
  MAIL_MODE?: string;
  /** Resend API key (secret). Needed when MAIL_MODE is "resend". */
  RESEND_API_KEY?: string;
  /** Sender address on a domain verified in Resend, e.g. "Incursion <noreply@example.com>". */
  MAIL_FROM?: string;
  /** Where operator alerts go (secret, so the address is not in the repository). */
  ALERT_EMAIL_TO?: string;
  /** Cloudflare account id, for the usage and error checks. */
  CF_ACCOUNT_ID?: string;
  /** Read-only "Account Analytics" API token (secret), for the usage and error checks. */
  CF_ANALYTICS_TOKEN?: string;
  /** Domain whose Email Routing sends in@<domain> to this Worker; unset hides projects' email addresses. */
  INBOUND_EMAIL_DOMAIN?: string;
  /** Maximum emails sent per UTC day (default 90; Resend's free tier allows 100). */
  MAIL_DAILY_LIMIT?: string;
  /** Google OAuth client (Google Cloud Console), for "Continue with Google" and Gmail sending. */
  GOOGLE_CLIENT_ID?: string;
  /** Its secret (wrangler secret). */
  GOOGLE_CLIENT_SECRET?: string;
  /** GitHub OAuth app (github.com › Settings › Developer settings), for "Sign in with GitHub". */
  GITHUB_OAUTH_CLIENT_ID?: string;
  /** Its client secret (wrangler secret). */
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  /** GitLab OAuth application (gitlab.com › Preferences › Applications), for "Sign in with GitLab". */
  GITLAB_OAUTH_CLIENT_ID?: string;
  /** Its secret (wrangler secret). */
  GITLAB_OAUTH_CLIENT_SECRET?: string;
  /** Slack app with the incoming-webhook scope, so a project's channel is connected with one approval. */
  SLACK_CLIENT_ID?: string;
  /** Its client secret (wrangler secret). */
  SLACK_CLIENT_SECRET?: string;
  /** Discord application, for the same. */
  DISCORD_CLIENT_ID?: string;
  /** Its client secret (wrangler secret). */
  DISCORD_CLIENT_SECRET?: string;
  /** Install address of a Slack app that works with this server; the Integrations page then offers it. */
  SLACK_APP_URL?: string;
  /**
   * Lets a server you run create workspaces and accounts (docs/operations.md, "Provisioning").
   * Secret, at least 32 characters; unset turns provisioning off.
   */
  PROVISIONING_KEY?: string;
  /** Web push keys (docs/push-notifications.md): without both, push notifications are off and hidden. */
  VAPID_PUBLIC_KEY?: string;
  /** Secret. */
  VAPID_PRIVATE_KEY?: string;
  /** PBKDF2 iterations for new password hashes. */
  PASSWORD_ITERATIONS?: string;

  /** R2 S3-API credentials, only needed to sign upload/download URLs. Secrets. */
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
  /** "1" on a self-hosted server (apps/edge/selfhost): files live on the server's own disk, so the R2 free-tier ceilings do not apply. */
  SELF_HOSTED?: string;
}
