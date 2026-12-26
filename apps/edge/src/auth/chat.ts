// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Connecting a Slack or Discord channel with one approval. Both let a person pick a channel while they
// approve, and answer with an address that posts to it: the same address people can paste by hand
// (workspace/slack.ts). Nothing else is asked for, and nothing else is kept.

import type { Env } from "../env";
import { isChatUrl } from "../workspace/slack";

export const CHAT_COOKIE = "qq_chat_oauth";

type TClient = { id: string; secret: string };
type TChatApp = {
  label: string;
  client: (env: Env) => TClient | null;
  authorize: string;
  scope: string;
  token: string;
  /** Where the channel's address is in the answer. */
  field: "incoming_webhook" | "webhook";
};

const both = (id: string | undefined, secret: string | undefined) => (id && secret ? { id, secret } : null);

export const CHAT_APPS = {
  slack: {
    label: "Slack",
    client: (env) => both(env.SLACK_CLIENT_ID, env.SLACK_CLIENT_SECRET),
    authorize: "https://slack.com/oauth/v2/authorize",
    scope: "incoming-webhook",
    token: "https://slack.com/api/oauth.v2.access",
    field: "incoming_webhook",
  },
  discord: {
    label: "Discord",
    client: (env) => both(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET),
    authorize: "https://discord.com/oauth2/authorize",
    scope: "webhook.incoming",
    token: "https://discord.com/api/oauth2/token",
    field: "webhook",
  },
} satisfies Record<string, TChatApp>;
export type TChatAppId = keyof typeof CHAT_APPS;

const redirectUri = (appOrigin: string, id: TChatAppId) => new URL(`/api/connect/${id}/callback`, appOrigin).href;

export const chatAuthUrl = (id: TChatAppId, client: TClient, appOrigin: string, state: string) =>
  `${CHAT_APPS[id].authorize}?${new URLSearchParams({
    response_type: "code",
    client_id: client.id,
    scope: CHAT_APPS[id].scope,
    redirect_uri: redirectUri(appOrigin, id),
    state,
  })}`;

/** The address of the channel the person picked. */
export const chatAddress = async (
  id: TChatAppId,
  client: TClient,
  appOrigin: string,
  code: string,
  fetcher: typeof fetch = fetch
): Promise<string> => {
  const response = await fetcher(CHAT_APPS[id].token, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: redirectUri(appOrigin, id),
      code,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const answer = (await response.json()) as Record<string, { url?: unknown } | undefined>;
  const url = answer[CHAT_APPS[id].field]?.url;
  if (typeof url !== "string" || !isChatUrl(url)) throw new Error(`${id} gave no channel address`);
  return url;
};
