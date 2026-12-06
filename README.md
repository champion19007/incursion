<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/incursion-dark.svg">
    <img src="docs/incursion-light.svg" alt="Incursion" width="320">
  </picture>
</h1>

<p align="center"><b>Plan, track and ship software in one fast app you own.</b></p>

<p align="center">
  <a href="#try-it-in-two-minutes"><b>Try it</b></a> ·
  <a href="#put-it-online"><b>Put it online</b></a> ·
  <a href="#what-you-can-do"><b>Features</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/board-dark.webp">
    <img src="docs/screenshots/board-light.webp" alt="A project board in Incursion, with work items in Backlog, Todo, In Progress and Done columns" width="100%">
  </picture>
</p>

Incursion is an open-source alternative to Jira and Linear. Work items, sprints, epics, docs, goals
and budgets live in one app, so your team doesn't juggle four separate tools.

- **Fast:** it keeps a copy of your workspace in the browser, so pages open instantly.
- **No server to run:** it runs on Cloudflare Workers, with one small database per workspace.
- **Yours:** it's free software under the AGPL, and you can run it in your own Cloudflare account.

## Try it in two minutes

You need [Node.js](https://nodejs.org) 22.18 or newer and [pnpm](https://pnpm.io). You don't need
a Cloudflare account to try it.

```sh
git clone https://github.com/champion19007/incursion.git
cd incursion
pnpm install
pnpm --filter=edge dev:local
```

Then:

1. Open http://127.0.0.1:8787 and sign up with any email address.
2. Copy the sign-in link from the terminal; emails are printed there instead of being sent.
3. Create a workspace and your first project.

Your data stays in `apps/edge/.wrangler/state` between runs.

Want something to look at first? With the app running, fill it with a demo workspace in a second
terminal:

```sh
pnpm --filter=edge seed:local
```

The demo accounts and their password are listed at the top of
[apps/edge/seed-local.mjs](apps/edge/seed-local.mjs).

## Put it online

Incursion deploys to your own Cloudflare account. Follow
[First-time setup](docs/operations.md#first-time-setup-each-environment) and then
[Deploy](docs/operations.md#deploy) in the operations guide. The same guide covers Google and GitHub
sign-in, backups and alerts.

## What you can do

### Work items

Tasks, bugs and stories with a rich-text editor, files, sub-items, relations (blocked by, blocking,
relates to), priorities, labels and custom properties. Show them as a list, a board or a table, and
save filters to share with your team.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/list-dark.webp">
  <img src="docs/screenshots/list.webp" alt="The work items list, grouped by state" width="100%">
</picture>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Sprints</h3>
      <p>Plan work in cycles and watch progress on a burndown chart.</p>
      <img src="docs/screenshots/cycles.webp" alt="A sprint with its burndown chart">
    </td>
    <td width="50%" valign="top">
      <h3>Agile planning</h3>
      <p>A backlog, epics with progress, estimates and work-in-progress warnings.</p>
      <img src="docs/screenshots/backlog.webp" alt="The agile backlog">
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Goals and ideas</h3>
      <p>Goals with measurable key results, linked to the work that gets them done, and an idea board
      that turns ideas into work.</p>
      <img src="docs/screenshots/goals.webp" alt="A goal with its linked work items">
    </td>
    <td width="50%" valign="top">
      <h3>Budget and costs</h3>
      <p>Set a budget per project and compare it with the expenses you record.</p>
      <img src="docs/screenshots/budget.webp" alt="A project budget compared with recorded expenses">
    </td>
  </tr>
</table>

### And also

- **Docs:** pages your team edits together live, with templates.
- **Automation:** rules that run when work changes.
- **Integrations:** a REST API, an MCP server so other tools can work with your projects, GitHub,
  GitLab, Bitbucket and Gogs webhooks that create and update work items, and sign-in with Google or
  GitHub.

## How it's built

| Part                 | What it is                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `apps/web`           | The React app people use.                                                                      |
| `apps/edge`          | The backend: a Cloudflare Worker, with one Durable Object (with its own SQLite) per workspace. |
| `packages/edge-sync` | The sync format shared by the server and the browser's local copy.                             |
| `apps/admin`         | Instance settings for whoever runs the server.                                                 |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem privately, see
[SECURITY.md](SECURITY.md).

## License

Incursion is free software under the [GNU Affero General Public License v3.0](LICENSE.txt), the same
license as [Plane](https://github.com/makeplane/plane), which it is built on. If you run a modified
version for other people over a network, you must offer them its source code.

Incursion started from Plane v1.4.3. Plane's copyright notices are kept, as the license requires;
see [COPYRIGHT.txt](COPYRIGHT.txt).
