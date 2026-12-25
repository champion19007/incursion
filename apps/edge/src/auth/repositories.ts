// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The repositories a person can choose from when connecting one to a project. They approve access at
// GitHub or GitLab, this reads the names once, and the access is given back: GitHub has no read-only
// permission for private repositories, so nothing that opens them is ever kept.

import { exchangeGitHubCode, GITHUB_API, githubAuthUrl, type TGitHubClient } from "./github";
import { exchangeGitLabCode, GITLAB_URL, gitlabAuthUrl, type TGitLabClient } from "./gitlab";

const PER_PAGE = 100;
// ponytail: the 1,000 most recently active; anything older can still be typed in.
const MAX_PAGES = 10;

const readNames = async (address: string, field: string, token: string, fetcher: typeof fetch) => {
  const names: string[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    // oxlint-disable-next-line no-await-in-loop -- only a full page has another after it
    const response = await fetcher(`${address}&per_page=${PER_PAGE}&page=${page}`, {
      headers: { accept: "application/json", authorization: `Bearer ${token}`, "user-agent": "Incursion" },
    });
    if (!response.ok) throw new Error(`repositories_${response.status}`);
    // oxlint-disable-next-line no-await-in-loop -- as above
    const found = (await response.json()) as Record<string, unknown>[];
    for (const repository of found) {
      const name = repository[field];
      // The same characters a connection accepts (web: edge/agile-integration-routes.ts).
      if (typeof name === "string" && /^[\w.\-/]{1,255}$/.test(name)) names.push(name);
    }
    if (found.length < PER_PAGE) break;
  }
  return names;
};

export const githubRepositoriesUrl = (client: TGitHubClient, appOrigin: string, state: string) =>
  githubAuthUrl(client, appOrigin, state, "repo");

export const githubRepositories = async (
  client: TGitHubClient,
  appOrigin: string,
  code: string,
  fetcher: typeof fetch = fetch
) => {
  const token = await exchangeGitHubCode(client, appOrigin, code, fetcher);
  try {
    return await readNames(`${GITHUB_API}/user/repos?sort=pushed`, "full_name", token, fetcher);
  } finally {
    await fetcher(`${GITHUB_API}/applications/${client.GITHUB_OAUTH_CLIENT_ID}/token`, {
      method: "DELETE",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Basic ${btoa(`${client.GITHUB_OAUTH_CLIENT_ID}:${client.GITHUB_OAUTH_CLIENT_SECRET}`)}`,
        "user-agent": "Incursion",
      },
      body: JSON.stringify({ access_token: token }),
    }).catch(() => undefined);
  }
};

export const gitlabRepositoriesUrl = (client: TGitLabClient, appOrigin: string, state: string) =>
  gitlabAuthUrl(client, appOrigin, state, "read_api");

export const gitlabRepositories = async (
  client: TGitLabClient,
  appOrigin: string,
  code: string,
  fetcher: typeof fetch = fetch
) => {
  const token = await exchangeGitLabCode(client, appOrigin, code, fetcher);
  try {
    const address = `${GITLAB_URL}/api/v4/projects?membership=true&simple=true&order_by=last_activity_at`;
    return await readNames(address, "path_with_namespace", token, fetcher);
  } finally {
    await fetcher(`${GITLAB_URL}/oauth/revoke`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: client.GITLAB_OAUTH_CLIENT_ID,
        client_secret: client.GITLAB_OAUTH_CLIENT_SECRET,
        token,
      }),
    }).catch(() => undefined);
  }
};
