// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import type { AuthDO } from "./auth/auth-do";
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

  /** Public origin of the app, e.g. https://app.example.com (used for cookies, links, Origin checks). */
  APP_ORIGIN: string;
  /** Public source repository (AGPL-3.0 section 13). */
  SOURCE_URL: string;
  /** HMAC key for session tokens. Secret; at least 32 random bytes. */
  SESSION_SECRET: string;
  /** "1" allows self sign-up. */
  ALLOW_SIGNUP?: string;
  /** "console" logs magic links (local dev), "capture" keeps them for tests. */
  MAIL_MODE?: string;
  /** Maximum emails sent per UTC day (default 90; Resend's free tier allows 100). */
  MAIL_DAILY_LIMIT?: string;
  /** PBKDF2 iterations for new password hashes. */
  PASSWORD_ITERATIONS?: string;

  /** R2 S3-API credentials, only needed to sign upload/download URLs. Secrets. */
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
}
