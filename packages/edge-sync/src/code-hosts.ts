// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/** Code hosts whose webhooks change work items. The id is also the actor in the history of what they changed. */
export const CODE_HOST_NAMES = {
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  gogs: "Gitea or Gogs",
} as const;

/** The code host's name when it, not a person, made a change. */
export const codeHostName = (actorId: string): string | undefined =>
  Object.hasOwn(CODE_HOST_NAMES, actorId) ? CODE_HOST_NAMES[actorId as keyof typeof CODE_HOST_NAMES] : undefined;
