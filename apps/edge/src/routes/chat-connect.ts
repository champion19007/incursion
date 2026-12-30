// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { CHAT_APPS, CHAT_COOKIE, chatAddress, chatAuthUrl } from "../auth/chat";
import { githubEnabled } from "../auth/github";
import { gitlabEnabled } from "../auth/gitlab";
import { OAUTH_COOKIE_SECONDS } from "../auth/google";
import { messagePage } from "../auth/page";
import { authStub } from "../auth/stub";
import { randomToken } from "../auth/tokens";
import type { Env } from "../env";
import { getCookie, HttpError, json } from "../http";
import { authenticateSession } from "./caller";
import { route } from "./router";
import { repositoriesKey } from "./sign-in";

// A Slack or Discord channel, connected with one approval (auth/chat.ts). It happens in a window of its
// own, which hands the channel's address to the Integrations page that opened it.

const chatApp = (env: Env, id: string | undefined) => {
  if (id !== "slack" && id !== "discord") throw new HttpError(404, "not_found");
  const client = CHAT_APPS[id].client(env);
  if (!client) throw new HttpError(404, `${id}_not_configured`);
  return { id, client, label: CHAT_APPS[id].label } as const;
};
const chatCookie = (env: Env, value: string, maxAge: number) =>
  `${CHAT_COOKIE}=${value}; Path=/api/connect; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.APP_ORIGIN.startsWith("https://") ? "; Secure" : ""}`;

route("GET", "/api/connect/:app/start", async (request, env, params) => {
  await authenticateSession(request, env);
  const { id, client } = chatApp(env, params.app);
  const state = randomToken();
  return new Response(null, {
    status: 302,
    headers: {
      location: chatAuthUrl(id, client, env.APP_ORIGIN, state),
      "set-cookie": chatCookie(env, state, OAUTH_COOKIE_SECONDS),
    },
  });
});

route("GET", "/api/connect/:app/callback", async (request, env, params, url) => {
  await authenticateSession(request, env);
  const { id, client, label } = chatApp(env, params.app);
  const done = { "set-cookie": chatCookie(env, "", 0) };
  const failed = (message: string, status: number) =>
    messagePage(`Couldn't connect ${label}`, message, status, done, {
      href: `/api/connect/${id}/start`,
      label: `Try ${label} again`,
    });
  const state = getCookie(request, CHAT_COOKIE);
  if (!state || url.searchParams.get("state") !== state)
    return failed("This took too long, or was started in another browser. Please start again.", 400);
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) return failed(`No ${label} channel was chosen.`, 400);
  let address: string;
  try {
    address = await chatAddress(id, client, env.APP_ORIGIN, code);
  } catch {
    return failed(`${label} did not confirm the channel. Please try again.`, 502);
  }
  const message = "The channel is on its way to Incursion. Close this window to go back.";
  return messagePage(`${label} is connected`, message, 200, done, undefined, `connect-${id}`, address);
});

/** The repositories this person can choose from; null until they connect that account. */
route("GET", "/api/users/me/repositories", async (request, env) => {
  const { user } = await authenticateSession(request, env);
  const names = async (id: string) =>
    JSON.parse((await authStub(env).aiKey(user.id, repositoriesKey(id))) ?? "null") as string[] | null;
  const [github, gitlab] = await Promise.all([names("github"), names("gitlab")]);
  return json({
    github: { available: githubEnabled(env), repositories: github },
    gitlab: { available: gitlabEnabled(env), repositories: gitlab },
  });
});

route("DELETE", "/api/users/me/repositories/:provider", async (request, env, params) => {
  const { user } = await authenticateSession(request, env);
  await authStub(env).deleteAiKey(user.id, repositoriesKey(params.provider!));
  return new Response(null, { status: 204 });
});
