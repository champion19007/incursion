/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TTask } from "./workbench";

// What the app asks the agent for on a person's behalf. Only names and numbers go in these messages:
// a title or description was written by someone else, and here it would read as the person's own words.

type TPullRequest = { repository: string; number: number };
const named = ({ repository, number }: TPullRequest) => `pull request ${number} of ${repository}`;

export const CHORES = {
  checks: {
    label: "Fix failing checks",
    ask: "Read the log of each failed check, and propose the smallest fix.",
  },
  comments: {
    label: "Address review comments",
    ask: "Go through the review comments that are still open. Propose the changes they ask for, and tell me about any you disagree with instead of changing code.",
  },
  update: { label: "Bring the branch up to date", ask: "Merge the base branch into it." },
  ready: { label: "Mark ready for review", ask: "Mark it ready for review." },
  reviewers: { label: "Ask for reviews", ask: "Ask these people for a review:" },
  merge: { label: "Merge once everything passes", ask: "Turn on merging once everything GitHub requires has passed." },
} as const;
export type TChore = keyof typeof CHORES;

/** Asks the agent to look after a pull request. */
export const choresTask = (pr: TPullRequest, chores: TChore[], reviewers: string): TTask => ({
  title: `Autopilot: ${pr.repository} #${pr.number}`,
  code: true,
  message: [
    `Look after ${named(pr)}. Do only these, in this order, and skip what is already done:`,
    ...chores.map(
      (chore, index) => `${index + 1}. ${CHORES[chore].ask}${chore === "reviewers" ? ` ${reviewers}` : ""}`
    ),
  ].join("\n"),
});

/** Asks the agent to review a pull request. */
export const reviewTask = (pr: TPullRequest): TTask => ({
  title: `Review: ${pr.repository} #${pr.number}`,
  code: true,
  message: `Review ${named(pr)} against the work items it is linked to. Tell me what you find first. Do not post it on GitHub unless I ask.`,
});

/** Asks the agent to write the code for a work item. */
export const codeTask = (key: string): TTask => ({
  title: `Write code: ${key}`,
  code: true,
  message: `Write the code for ${key}. Read the work item and its comments, find the right repository and files, and tell me your plan in a few lines. Then propose a pull request that names ${key} in its title.`,
});

/** Coding agents that work on GitHub, started there by our agent (create_coding_task in apps/edge/src/agent/code.ts). */
export const OUTSIDE_AGENTS = ["GitHub Copilot", "Claude Code"] as const;
export type TOutsideAgent = (typeof OUTSIDE_AGENTS)[number];

/** Asks the agent to hand the code for a work item to another coding agent. */
export const outsideTask = (key: string, other: TOutsideAgent): TTask => ({
  title: `${other}: ${key}`,
  code: true,
  message: `Hand the code for ${key} to ${other}. Read the work item and its comments, find the right repository and files, and propose one coding task for ${other} that names ${key}. Once it is there, propose a link to it on ${key}.`,
});

/** What the agent does with a work item it was given without a word. */
export const ITEM_TASK =
  "Look after this work item. Read it with its comments, sub-items and related work. Tell me in a few lines where it stands, what is missing, and what to do next. Then propose the changes you can make yourself. Propose none if it needs none.";

/** Asks the agent to find patterns in a project's feedback. */
export const signalsTask = (project: string): TTask => ({
  title: `Patterns in feedback: ${project}`,
  message: `Find patterns in the feedback of ${project}. Read all requests in its intake, waiting and decided. Group those about the same need, the most common first. For each group give a name, how many requests there are, their keys, one short quote, and any existing work item that covers it. Then say which one to take up first, and why. If there are too few requests to see a pattern, say so.`,
});
