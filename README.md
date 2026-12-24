<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/incursion-dark.svg">
    <img src="docs/incursion-light.svg" alt="Incursion" width="320">
  </picture>
</h1>

<p align="center"><b>A team's tasks, code reviews, docs and goals in one place, with a running count of what's left.</b></p>

<p align="center">
  <a href="https://incursion-site.champion19007.workers.dev"><b>Website</b></a> ·
  <a href="https://incursion-edge.champion19007.workers.dev"><b>Open the app</b></a> ·
  <a href="#try-it-on-your-computer"><b>Try it</b></a> ·
  <a href="#put-it-online"><b>Host it yourself</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contribute</b></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/board-dark.webp">
    <img src="docs/screenshots/board.webp" alt="A sprint board in Incursion: cards in Backlog, Todo, In Progress and In Review, with dates, people and labels" width="100%">
  </picture>
</p>

Incursion is an open-source project tracker for software teams. Use our cloud, or run it free on your own
server.

- **Boards open straight away.** Your workspace is kept in the browser, so nothing waits for the network.
  Changes reach your team live.
- **There's no database server to look after.** Each workspace is its own small SQLite database.
- **You can keep it.** It's free software under the AGPL. Run it with Docker, on Kubernetes or in your own
  Cloudflare account.

## Follow one bug through it

The pictures show Harbour Ferries, a company we made up. Its booking team has a bug: two people can both
pay for the last car space on the same boat.

### The task says what's wrong

Write up what happens now and what fixed looks like. Split it into sub-items, attach files, mark what
blocks it and settle questions in the comments.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/task-dark.webp">
  <img src="docs/screenshots/task.webp" alt="The task 'Hold seats for ten minutes while someone pays', with its description, sub-items and properties" width="100%">
</picture>

### The pull request is linked to it

Name a task in a pull request, such as `BOOK-1`, and the two are linked. Opening the pull request starts the
task, and merging it finishes it. **Reviews** puts every open pull request on one board and marks the ones
waiting for you. It works with GitHub, GitLab, Bitbucket, Gitea and Gogs, and needs no access token for your code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/reviews-dark.webp">
  <img src="docs/screenshots/reviews.webp" alt="The Reviews board: pull requests in lanes by review stage, with check results, reviewers and whose turn it is" width="100%">
</picture>

### The sprint shows what's left

Progress and the burndown are counted from the work itself. When a sprint ends, unfinished work moves to the
next one.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/sprint-dark.webp">
  <img src="docs/screenshots/sprint.webp" alt="Sprint 14, with its progress, burndown chart and how much each person has finished" width="100%">
</picture>

### The objective shows why it matters

Group epics from any project under one objective, with an owner, milestones and a health update. This bug sits
under "Booking is quicker than phoning".

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/objectives-dark.webp">
  <img src="docs/screenshots/objectives.webp" alt="Three objectives with their health, progress, epics and milestones" width="100%">
</picture>

## The rest of the toolbox

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>Docs</h4>
      <p>Specs, notes and decisions beside the work they describe. Write together, live, and look back at earlier versions.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/doc-dark.webp">
        <img src="docs/screenshots/doc.webp" alt="A doc called 'How seat holds work'">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h4>Backlog</h4>
      <p>Estimate stories, put them in a sprint and see how far along each epic is.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/backlog-dark.webp">
        <img src="docs/screenshots/backlog.webp" alt="The product backlog, with states and points, beside the sprints">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>Automations</h4>
      <p>Rules that run on a schedule or when work changes. Start from a ready-made one or write your own.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/automations-dark.webp">
        <img src="docs/screenshots/automations.webp" alt="Two automation rules written as plain sentences, above a set of ready-made ones">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h4>Budgets</h4>
      <p>Set a budget for a project, record what you spend and see where it will end up.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/budget-dark.webp">
        <img src="docs/screenshots/budget.webp" alt="A project's budget, what has been spent and a forecast">
      </picture>
    </td>
  </tr>
</table>

There are also list, calendar, table and timeline layouts, saved views, reports, and a phone layout.

### Works with what you have

- **AI agent:** ask about your work, turn a task into a pull request, or have a pull request checked against
  its plan. It changes nothing until you approve, and runs on [your own key](docs/ai-agent.md) from
  Anthropic, OpenAI or Google.
- **AI tools:** the built-in [MCP server](docs/mcp.md) lets Claude, Cursor, Codex and others read and update
  your work, with your permissions.
- **Scripts:** a REST API with personal tokens, and webhooks that send changes to an address you choose.
- **Chat:** post a project's changes to Slack, Discord or Microsoft Teams.
- **Anything that can send JSON:** each project can have a secret address that turns a request into a task.
- **Your old tracker:** bring your work in from another tracker, a CSV file or GitHub issues.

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
