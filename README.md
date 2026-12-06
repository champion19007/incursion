# Incursion

**Project management for software teams: plan, track and ship in one place.**

Incursion brings work items, sprints, epics, documents, goals and budgets together in one fast app,
so a team doesn't need four separate tools. It runs on Cloudflare Workers, keeps a copy of your
workspace in the browser so pages open instantly, and comes with an AI agent that can turn a
plain description into a project plan.

## What you can do

- **Work items:** tasks, bugs and stories with a rich-text editor, files, sub-items, relations
  (blocked by, blocking, relates to), priorities, labels and custom properties.
- **Agile planning:** a backlog, sprints (cycles), epics with progress, estimates and work-in-progress
  warnings.
- **Views:** list, board and table layouts with saved filters you can share.
- **Docs:** pages your team edits together live, with templates.
- **Goals and ideas:** goals with measurable key results, and an idea board that turns ideas into
  work.
- **Time and money:** time tracking with weekly timesheets, project budgets, hourly rates and
  expenses.
- **Automation and AI:** rules that run on changes, and an agent that drafts plans and explains
  features.
- **Integrations:** a REST API, an MCP server for AI tools, GitHub, GitLab, Bitbucket and Gogs
  webhooks that create and update work items, and sign-in with Google or GitHub.

## How it's built

| Part                 | What it is                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `apps/web`           | The React app people use.                                                                      |
| `apps/edge`          | The backend: a Cloudflare Worker, with one Durable Object (with its own SQLite) per workspace. |
| `packages/edge-sync` | The sync format shared by the server and the browser's local copy.                             |
| `apps/admin`         | Instance settings for whoever runs the server.                                                 |

## Run it locally

You need Node 22.18 or newer and pnpm (the version pinned in `package.json`).

```sh
pnpm install
pnpm --filter=edge dev:local
```

More detail: [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md) and [deploy/README.md](deploy/README.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. To report a security problem, see
[SECURITY.md](SECURITY.md).

## License

Incursion is free software under the [GNU Affero General Public License v3.0](LICENSE.txt), the same
license as [Plane](https://github.com/makeplane/plane), which it is built on. If you run a modified
version for other people over a network, you must offer them its source code.

Incursion started from Plane v1.4.3. Plane's copyright notices are kept, as the license requires;
see [COPYRIGHT.txt](COPYRIGHT.txt).
