<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/incursion-dark.svg">
    <img src="docs/incursion-light.svg" alt="Incursion" width="320">
  </picture>
</h1>

<p align="center"><b>The project tracker you own.</b></p>

<p align="center">
  <a href="https://incursion-edge.champion19007.workers.dev"><b>Open the app</b></a> ·
  <a href="#what-you-can-do"><b>Features</b></a> ·
  <a href="#try-it-on-your-computer"><b>Try it</b></a> ·
  <a href="#put-it-online"><b>Host it yourself</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contribute</b></a>
</p>

<p align="center">
  <a href="LICENSE.txt"><img src="https://img.shields.io/badge/license-AGPL--3.0-111111" alt="License: AGPL-3.0"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/board-dark.webp">
    <img src="docs/screenshots/board-light.webp" alt="A project board in Incursion: work item cards in columns, one for each state" width="100%">
  </picture>
</p>

Incursion is an open-source alternative to Jira and Linear, with sprints, code reviews, docs and goals
in the same app. Use our cloud, or run it free on your own server.

- **It opens from a local copy.** Your workspace is kept in the browser, so boards and lists don't wait
  for the network. Changes reach your team live.
- **There's no database server to look after.** Each workspace is its own small SQLite database.
- **It's yours.** Incursion is free software under the AGPL. Run it with Docker, on Kubernetes or in your
  own Cloudflare account.

## What you can do

### Track the work

Write up tasks, bugs and stories with files, checklists, sub-items and comments. Mark what blocks what.
Look at the same work as a list, board, calendar, table or timeline, then save the filter and share it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/list-dark.webp">
  <img src="docs/screenshots/list.webp" alt="A project's work items in a list, grouped by state, with priority, assignee and labels on each row" width="100%">
</picture>

### See every pull request in one place

Reviews is a board of the pull requests in your connected repositories, from GitHub, GitLab, Bitbucket,
Gitea and Gogs. They move from Waiting for review to Changes requested, Approved and Done.

Add your username and Incursion marks the ones where it's your turn: to review, make changes, fix the
checks or merge. Name a work item in a pull request, such as `WEB-42`, and the two are linked. Opening the
pull request starts the work item, and merging it finishes it.

Reviews runs on webhooks, so it needs no access token for your code. You read the diff and merge on the
code host, one click away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/reviews-dark.webp">
  <img src="docs/screenshots/reviews.webp" alt="The Reviews board: pull requests in lanes by review stage, with their reviewers, check results and linked work items" width="100%">
</picture>

### Plan it, and know what it costs

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>Sprints</h4>
      <p>Plan in cycles, with progress and a burndown chart. Unfinished work moves to the next cycle when one ends.</p>
      <img src="docs/screenshots/cycles.webp" alt="The cycles page, with the active sprint's progress, burndown chart and assignees">
    </td>
    <td width="50%" valign="top">
      <h4>Backlog and epics</h4>
      <p>Estimate stories, put them in a sprint and see how far along each epic is. A column that takes on too much gets a warning.</p>
      <img src="docs/screenshots/backlog.webp" alt="The product backlog, with states and points, beside a list of sprints">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>Goals and ideas</h4>
      <p>Link goals and their key results to the work behind them. Collect ideas, and turn the good ones into work.</p>
      <img src="docs/screenshots/goals.webp" alt="The goals page, showing a goal with its target date and linked work items">
    </td>
    <td width="50%" valign="top">
      <h4>Budgets</h4>
      <p>Set a budget for a project and compare it with the expenses you record.</p>
      <img src="docs/screenshots/budget.webp" alt="A project's cost report, comparing its budget with recorded expenses">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>Automations</h4>
      <p>Rules that run on a schedule or when work changes. Get a reminder before a due date, or close a parent when its sub-items are done.</p>
      <img src="docs/screenshots/automations.webp" alt="The automations page, with a project's rules written as plain sentences">
    </td>
    <td width="50%" valign="top">
      <h4>Reports</h4>
      <p>Velocity, burndown, cumulative flow and lead time, counted from the work itself. Pick the charts you want to see.</p>
      <img src="docs/screenshots/reports.webp" alt="The reports page, with charts of sprint progress and completed work">
    </td>
  </tr>
</table>

### Write it down

Keep specs, notes and decisions beside the work they describe. Several people can edit a doc at once.
Start from a template, such as meeting notes or a retrospective, and look back at earlier versions.

### Connect your other tools

- **AI agent:** ask about your work, turn a work item into a pull request, have a pull request checked
  against its plan, or find patterns in feedback. It changes nothing until you approve, and runs on
  [your own key](docs/ai-agent.md) from Anthropic, OpenAI or Google.
- **AI tools:** the built-in [MCP server](docs/mcp.md) lets Claude, Cursor, Codex and others read and
  update your work, with your permissions.
- **Scripts:** a REST API with personal tokens, and webhooks that send changes to an address you choose.
- **Chat:** post a project's changes to Slack, Discord or Microsoft Teams.
- **Anything that can send JSON:** each project can have a secret address that turns a request into a work
  item. It works with Zapier, Make, n8n, Sentry and forms.
- **Your old tracker:** import from Trello, Jira, Asana, Pivotal Tracker, a CSV file or GitHub issues.

<img src="docs/screenshots/integrations.webp" alt="The integrations page, a searchable catalogue of code hosts, chat apps, automation tools and importers" width="100%">

Everything above is in this repository. Paid extras, such as an AI project manager and single sign-on, come
from a separate service called Incursion Pro.

<a id="try-it-in-two-minutes"></a>

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer and [pnpm](https://pnpm.io). You don't need a
Cloudflare account.

```sh
git clone https://github.com/champion19007/incursion.git
cd incursion
pnpm install
pnpm turbo run build --filter="./packages/*"
pnpm --filter=edge dev:local
```

The last command builds the web app, which takes a few minutes, and then starts it. When the terminal says
`Ready`:

1. Open http://127.0.0.1:8787. Use that address, not `localhost`.
2. Sign up with any email address. Nothing is emailed: sign-in links are printed in the terminal.
3. Create a workspace and your first project.

Your data stays in `apps/edge/.wrangler/state` between runs.

Want something to look at first? Leave the app running and add a demo workspace from a second terminal:

```sh
pnpm --filter=edge seed:local
```

The demo accounts and their password are at the top of
[apps/edge/seed-local.mjs](apps/edge/seed-local.mjs).

## Put it online

### On your own server

One command installs Incursion with Docker, and sets up HTTPS and daily backups. You need a Linux server
with 1 vCPU and 1 GB of memory, and a domain name that points to it for HTTPS.

```sh
curl -fsSL https://raw.githubusercontent.com/champion19007/incursion/main/deploy/docker/install.sh | sudo bash
```

It asks for your domain and the admin's email address. After that, the `incursion` command looks after it:

```sh
incursion status    # what is running, the version, the last backup
incursion upgrade   # backs up first, and rolls back if the new version won't start
incursion restore   # goes back to a backup you name
```

### Other ways to run it

| Where                   | How                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Kubernetes              | [Use the Helm chart](docs/self-hosting.md#kubernetes) on a cluster you already run.                                          |
| Your Cloudflare account | Do the [first-time setup](docs/operations.md#first-time-setup-each-environment), then [deploy](docs/operations.md#deploy).   |
| Our cloud               | [Sign up](https://incursion-edge.champion19007.workers.dev). There's nothing to install, and the free plan has usage limits. |

### Guides

- [Self-hosting](docs/self-hosting.md): settings, email, your own proxy and troubleshooting
- [Cloudflare operations](docs/operations.md): sign-in with Google, GitHub or GitLab, alerts and rollbacks
- [Backups and restore](docs/backups.md)
- [AI agent](docs/ai-agent.md): using it with your own key
- [MCP server](docs/mcp.md): connecting an AI tool

## How it's built

Incursion is a React app and one Cloudflare Worker. Self-hosted installs run the same Worker on
[workerd](https://github.com/cloudflare/workerd), Cloudflare's open-source runtime.

```mermaid
flowchart LR
  subgraph Browser
    UI["React app"] <--> Copy[("Local copy<br/>SQLite")]
  end
  Copy <-->|"Live sync"| Worker["Cloudflare Worker"]
  Worker <--> Workspace[("One SQLite database<br/>per workspace")]
  Worker <--> Accounts[("Accounts and<br/>sessions")]
  Worker <--> Files[("Files and<br/>backups")]
```

An edit is applied to the local copy first, then sent to the workspace's database, which checks permissions
and passes it on to everyone who can see it. Edits made offline are sent when you reconnect.

| Folder                                     | What's in it                                           |
| ------------------------------------------ | ------------------------------------------------------ |
| [`apps/web`](apps/web)                     | The app people use, written in React and TypeScript.   |
| [`apps/edge`](apps/edge)                   | The whole backend: the Worker and its Durable Objects. |
| [`apps/edge/selfhost`](apps/edge/selfhost) | What the backend needs to run on your own server.      |
| [`packages/edge-sync`](packages/edge-sync) | The sync code shared by the browser and the server.    |
| [`deploy`](deploy)                         | The Docker install and the Helm chart.                 |

## Contributing

Bug reports, fixes, translations and ideas are all welcome.
[Open an issue](https://github.com/champion19007/incursion/issues/new/choose) to report a bug or suggest a
feature, and read [CONTRIBUTING.md](CONTRIBUTING.md) before you send a pull request. Everyone taking part
follows the [code of conduct](CODE_OF_CONDUCT.md).

## Security

Please don't open a public issue for a security problem. [SECURITY.md](SECURITY.md) explains how to report
it privately.

## License

Incursion is free software under the [GNU Affero General Public License v3.0](LICENSE.txt). If you run a
modified version for other people over a network, you must offer them its source code.
