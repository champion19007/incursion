/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export interface IWebhook {
  created_at: string;
  cycle: boolean;
  id: string;
  is_active: boolean;
  issue: boolean;
  issue_comment: boolean;
  /** Why the last delivery failed; null once one arrives. */
  last_error?: string | null;
  last_error_at?: string | null;
  module: boolean;
  project: boolean;
  secret_key?: string;
  updated_at: string;
  url: string;
  /** Failed deliveries that will be sent again. */
  waiting?: number;
}

export type TWebhookEventTypes = "all" | "individual";
