// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

/**
 * What's new: one entry per release, newest first. Add an entry whenever an update ships; the
 * "What's new" button shows a dot until each person has opened the newest one.
 * `id` is the release date (YYYY-MM-DD, with a suffix such as "-2" for a second release that day),
 * so ids sort in release order.
 */
export type TRelease = {
  id: string;
  date: string;
  title: string;
  items: string[];
};

/**
 * How many releases this person hasn't seen, for the dot on the button. `lastSeenId` is the newest
 * release id they opened on this device, or null if they never opened the panel.
 */
export const unseenCount = (releases: TRelease[], lastSeenId: string | null): number => {
  if (releases.length === 0) return 0;
  // A first visit gets a gentle nudge for the newest release, not the whole history.
  if (lastSeenId === null) return 1;
  // Ids are dates, so "newer than" still works if the release they last saw was removed.
  return releases.filter((release) => release.id > lastSeenId).length;
};

export const CHANGELOG: TRelease[] = [
  {
    id: "2026-12-31",
    date: "31 December 2026",
    title: "What you type is kept",
    items: [
      "A new work item, a description or a comment that could not be saved stays where you typed it. A half-typed work item is still there after a reload.",
      "Importing is about six times faster. It shows its progress, links stories to their epic, and names the people to add first.",
      "Drag work to another day in the calendar.",
      "Move a cycle's open work to another cycle in one go.",
      "An estimate counts as points in sprints, and velocity counts work items when none has points.",
      "Search shows every result, and finds docs that are not in a project.",
      "A webhook that fails is sent again, up to five times. Settings show the last failure.",
      "History says when an automation or your code host made a change, instead of naming a person.",
      "When the connection goes quiet, the app reconnects and sends again what was not confirmed.",
    ],
  },
  {
    id: "2026-12-30",
    date: "30 December 2026",
    title: "A guided first start, and planning redesigned",
    items: [
      "Creating a workspace is simpler, and an empty Home offers a guided project setup and a short tutorial.",
      "Backlog, epics, objectives, budgets, imports and settings are redesigned. Each page says what it is for.",
      "Set status and points, reorder, filter and plan into a sprint, all from the backlog.",
      "What one person deletes also leaves everyone else's screen, and lists no longer go blank while they refresh.",
      "Menus near the bottom of the window stay on the screen.",
      "Adding a reaction no longer says that it failed.",
    ],
  },
  {
    id: "2026-12-27",
    date: "27 December 2026",
    title: "Settings that do what they say",
    items: [
      "Auto-close and auto-archive now do their work every day.",
      "A project's lead, default assignee and icon are kept, and new work goes to the default assignee.",
      "Click anywhere on a row to flip its switch. Switches no longer jump back.",
      "A settings page that cannot load says so and offers Try again.",
      "Work item IDs stay on one line.",
    ],
  },
  {
    id: "2026-12-26",
    date: "26 December 2026",
    title: "Two-factor sign-in, and connections in one approval",
    items: [
      "Two-factor sign-in with an authenticator app, in Settings › Account › Security.",
      "Connect GitHub and AI tools by approving once, with nothing to copy and paste.",
      "Notifications on your phone or desktop while Incursion is closed, where the server is set up for them.",
      "The inbox shows how many messages are new, and groups them by day.",
      "Board cards leave out what the board already says.",
      "Change password works, and more than five workspaces open in one browser.",
      "An invitation can only be accepted from its link or by the address it was sent to.",
    ],
  },
  {
    id: "2026-12-25",
    date: "25 December 2026",
    title: "An AI agent on your own key, and an app made for phones",
    items: [
      "AI agent: it runs on your own Anthropic, OpenAI or Google key. It answers questions about your work, and can change work items, write code and review pull requests. It asks you before it changes anything. Add a key in Settings › Account › AI agent.",
      "The app is designed for phones, with tabs at the bottom and a round button to create work.",
      "A new black and white look, light or dark, with a bar of icons on the left.",
      "Reviews: pull requests from your connected code host, grouped by what each one is waiting for.",
      "Docs have a home page, collections, templates and comments. You can publish a doc, or export it as PDF or Markdown.",
      "Reports have new charts with details on hover. Use Customize to arrange Reports and Home your way.",
      "Setup steps for connecting the AI tools on your computer, and an address that only lets them look things up.",
      "Workspaces open faster, and lists redraw only what changed.",
      "The number of a deleted work item is never given to a new one.",
      "Stickies are gone. Images can no longer be added to docs or attached to work items; images already in docs still show.",
    ],
  },
  {
    id: "2026-12-07-2",
    date: "7 December 2026",
    title: "A calmer sidebar, and the PM tools",
    items: [
      "The sidebar is grouped like other tools: Home and Your work at the top, then a Workspace group you can open and close, then Pinned and Projects.",
      "Everyone picks a layout: Simple (work items, docs and intake) or Project manager (sprints, epics, reports and the rest). Switch in Settings › Preferences.",
      "An Epics page with Kanban, Column and Table views, and a Status page that shows people across workflow states.",
      "One Reports page with a chart picker, a Gantt chart, sprint burndown with an ideal line, and velocity.",
      "Budgets: a budget period, category budgets, a forecast, spending by category and month, and a CSV export.",
      "Totals on list groups and board columns, goal health, the linked goal on each idea, and dragging ideas.",
      "Boards & canvases are gone; risks are work items with the Risk label.",
    ],
  },
  {
    id: "2026-12-07",
    date: "7 December 2026",
    title: "Incursion colours",
    items: [
      "The app now uses the logo's blue and orange. The dark theme is a neutral graphite instead of navy.",
      "The page you're on is marked in the sidebar with an orange bar.",
      "Work item details and the create forms show each field as a row: the label on the left, the value on the right.",
      "Loading screens show the animated Incursion logo.",
    ],
  },
  {
    id: "2026-12-04",
    date: "4 December 2026",
    title: "Faster and smoother",
    items: [
      "Moving a card to another column, or changing its status anywhere, updates instantly. The board no longer greys out and redraws.",
      "The app opens much faster after an update: about 1 second instead of up to 13.",
      "Boards with many cards do far less work when anything changes.",
    ],
  },
  {
    id: "2026-12-02",
    date: "2 December 2026",
    title: "AI that does the busywork",
    items: [
      "Describe a work item in one sentence and AI fills in the title, priority, assignee, labels and dates. You confirm before it's created.",
      "Intake requests arrive triaged: AI suggests labels, a priority and a likely duplicate.",
      'Filter by asking, for example "Priya\'s overdue bugs", instead of building filters by hand.',
      "Break a big work item into sub-items in one click.",
      "A weekly project recap and a cycle wrap-up, written for you.",
      "The AI agent page plans a project, cycle and work items from one command, shows the plan, then sets it up.",
      'Recurring work items: "every Monday: standup notes" creates itself.',
      "Reply to a comment in a thread.",
      "Search operators such as is:open and assignee:me.",
    ],
  },
  {
    id: "2026-11-30",
    date: "30 November 2026",
    title: "Fixes",
    items: ["The month and year menus in the date picker are readable in the dark theme."],
  },
  {
    id: "2026-11-29",
    date: "29 November 2026",
    title: "A new look, tutorials and GitHub sign-in",
    items: [
      "A brighter navy theme, with boards, work item pages and lists redesigned so everything fits on one screen.",
      "A first-run tour, a ? button on each page that explains it, and a practice project with sample data.",
      "Two-key shortcuts are held together (N + P). Prefer pressing them one after another? Turn on sticky keys in Settings › Preferences.",
      "Sign in with email and password, Google or GitHub, all on one screen.",
      "On phones, a tab bar at the bottom for Home, My work, Inbox and Projects.",
    ],
  },
];
