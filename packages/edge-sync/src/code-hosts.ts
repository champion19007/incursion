// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/** Code hosts whose webhooks change work items. The id is also the actor in the history of what they changed. */
export const CODE_HOST_NAMES = {
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  gogs: "Gitea or Gogs",
} as const;

/** The actor in the history of what an automation rule changed. */
export const AUTOMATION_ACTOR = "automation";

/** The AI agent, in an @mention and as the sender of its notifications. */
export const AGENT_ACTOR = "agent";

/** Who did something when it was not a person: a code host, an automation rule or the AI agent. */
export const codeHostName = (actorId: string): string | undefined => {
  if (actorId === AUTOMATION_ACTOR) return "Automation";
  if (actorId === AGENT_ACTOR) return "Agent";
  return Object.hasOwn(CODE_HOST_NAMES, actorId) ? CODE_HOST_NAMES[actorId as keyof typeof CODE_HOST_NAMES] : undefined;
};
