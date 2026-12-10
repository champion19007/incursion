// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/**
 * The practice project, like Shortcut's "Get Started" story: one work item with a welcome and
 * quick tips, and under it a sub-item per lesson, each saying what to try. People learn by doing
 * it in the app instead of asking how. It is an ordinary project, deleted from its settings like
 * any other.
 */
export const PRACTICE_NAME = "Practice project";
const PRACTICE_IDENTIFIER = "PRACTICE";

type TLesson = { name: string; intro: string; steps: string[] };

const html = (lesson: TLesson) =>
  `<p>${lesson.intro}</p><ul>${lesson.steps.map((step) => `<li><p>${step}</p></li>`).join("")}</ul>`;

/** The work item at the top: a welcome and quick tips. */
export const GET_STARTED: TLesson = {
  name: "Get started with Incursion",
  intro:
    "Welcome! The sub-items below each show one part of Incursion. Open one, try what it says, then mark it <strong>Done</strong>.",
  steps: [
    "<strong>Ctrl K</strong> (⌘K on a Mac) finds anything and runs any command.",
    "The <strong>?</strong> at the top right of each page explains the page and replays its tour.",
    "Type <strong>@</strong> in a description or comment to mention a teammate.",
    "Type <strong>/</strong> in a description for headings, lists, tables and more. Drag images straight in.",
  ],
};

/** The sub-items under it, in order. */
export const PRACTICE_WORK_ITEMS: TLesson[] = [
  {
    name: "Try the basics on this work item",
    intro: "Everything about a work item is in the panel beside its description.",
    steps: [
      "Assign it to yourself.",
      "Give it a priority, a label and a due date.",
      "Add a comment below. Comments take @mentions and images too.",
    ],
  },
  {
    name: "Break work down into sub-items, cycles and modules",
    intro: "Big work gets easier in small pieces.",
    steps: [
      "<strong>Sub-items</strong>: add one to this work item, like the ones under Get started with Incursion.",
      "<strong>Cycles</strong> are time boxes, like sprints. Add this work item to the Practice cycle.",
      "<strong>Modules</strong> group the work for one feature. Add it to the Practice module.",
    ],
  },
  {
    name: "Move work across the board",
    intro: "Lists, boards, calendars and timelines all show the same work items.",
    steps: [
      "Switch this project's work items to the board and drag this card to another column.",
      "Rename the columns in <strong>Project settings › States and workflows</strong>.",
    ],
  },
  {
    name: "Connect GitHub or GitLab",
    intro: "Pull requests that mention a work item link to it and move it along.",
    steps: [
      "Connect a repository in the project's <strong>Agile planning › Connections</strong>.",
      "Put this work item's ID (at the top of the page) in a pull request title to link them.",
    ],
  },
  {
    name: "Make the project fit your team",
    intro: "Each project has its own <strong>Project settings</strong>.",
    steps: [
      "<strong>States and workflows</strong> and <strong>Labels</strong> for how your team works.",
      "<strong>Estimates</strong> for points or hours, and <strong>Templates</strong> for work you repeat.",
      "<strong>SLAs</strong> to promise how soon urgent work gets done.",
      "<strong>Features</strong> turns cycles, modules, pages, intake and more on or off.",
    ],
  },
  {
    name: "Share progress with initiatives and reports",
    intro: "Show where the work stands without a status meeting.",
    steps: [
      "<strong>Initiatives</strong> group projects toward a bigger goal.",
      "<strong>Reports</strong> chart the work across projects.",
      "Any list or board can be saved as a <strong>view</strong> to share.",
    ],
  },
  {
    name: "Connect Slack",
    intro: "Post a project's new work, moves and comments to a channel.",
    steps: [
      "Add a Slack incoming webhook in the project's <strong>Agile planning › Connections</strong>.",
      "Discord and Microsoft Teams work the same way.",
    ],
  },
  {
    name: "Automate the busywork",
    intro: "Let Incursion do the repetitive steps.",
    steps: [
      "<strong>Automations</strong> in the sidebar run actions when work changes, or on a schedule.",
      "Work you repeat every week can be created for you as a recurring work item.",
    ],
  },
  {
    name: "Invite your team",
    intro: "Incursion is better together.",
    steps: [
      "Admins invite people in <strong>Workspace settings › Members and invites</strong>.",
      "Bring work from Jira, Trello, Asana, Pivotal or a CSV in <strong>Workspace settings › Imports</strong>.",
    ],
  },
  {
    name: "What's next?",
    intro: "You have seen the main parts of Incursion.",
    steps: [
      "Help › Restart tutorials replays every tour. Help › Send feedback tells us what is missing.",
      "When you are done, delete this project from <strong>Project settings › General</strong>.",
    ],
  },
];

const DAY = 24 * 60 * 60 * 1000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

type TDeps = {
  /** Projects the person can already see, to reuse a practice project rather than make a second. */
  projects: { id: string; name: string; identifier: string }[];
  createProject: (data: Record<string, unknown>) => Promise<{ id: string }>;
  createWorkItem: (
    projectId: string,
    data: { name: string; description_html: string; parent_id?: string }
  ) => Promise<{ id: string } | undefined>;
  createCycle: (projectId: string, data: { name: string; start_date: string; end_date: string }) => Promise<unknown>;
  createModule: (projectId: string, data: { name: string; description: string }) => Promise<unknown>;
  now?: () => number;
};

/** Creates the practice project (or finds the existing one) and returns its id. */
export async function createPracticeProject(deps: TDeps): Promise<string> {
  const existing = deps.projects.find((project) => project.name === PRACTICE_NAME);
  if (existing) return existing.id;

  // A workspace may already use PRACTICE as an identifier for something else.
  const taken = new Set(deps.projects.map((project) => project.identifier.toUpperCase()));
  let identifier = PRACTICE_IDENTIFIER;
  for (let n = 2; taken.has(identifier); n += 1) identifier = `PRACTICE${n}`;

  const project = await deps.createProject({
    name: PRACTICE_NAME,
    identifier,
    description: "Sample work to learn Incursion by doing. Delete this project from its settings when you are done.",
    network: 2,
  });

  const parent = await deps.createWorkItem(project.id, { name: GET_STARTED.name, description_html: html(GET_STARTED) });
  // Last lesson first: sub-items list newest first, so they then read in order.
  for (let index = PRACTICE_WORK_ITEMS.length - 1; index >= 0; index -= 1) {
    const lesson = PRACTICE_WORK_ITEMS[index]!;
    // oxlint-disable-next-line no-await-in-loop -- one at a time keeps them in that order
    await deps.createWorkItem(project.id, { name: lesson.name, description_html: html(lesson), parent_id: parent?.id });
  }
  const now = (deps.now ?? Date.now)();
  await deps.createCycle(project.id, {
    name: "Practice cycle",
    start_date: isoDay(now),
    end_date: isoDay(now + 13 * DAY),
  });
  await deps.createModule(project.id, {
    name: "Practice module",
    description: "A module groups the work for one feature. Add some of the practice work items to it.",
  });
  return project.id;
}
