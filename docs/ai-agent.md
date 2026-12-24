# AI agent

The **Workbench** is where you hand work to the AI agent. It answers questions about your workspace,
creates and updates work, and writes and reviews code. It is
part of the open server and runs on your own key from Anthropic, OpenAI or Google: that company bills
you, and nothing needs setting up on the server.

## Add a key

1. Create a key: [Anthropic](https://platform.claude.com/settings/keys),
   [OpenAI](https://platform.openai.com/api-keys) or [Google](https://aistudio.google.com/apikey).
2. Paste it in **Settings → Account → AI agent**, or on the Workbench itself.

The key is checked with the company before it is saved. Each person adds their own; nobody else in the
workspace can use or see it.

## What it can do

It has the tools of the [MCP server](mcp.md) and runs them as you, so it can never see or change
anything you could not. It looks things up on its own. Every change it wants to make is shown to you
first, and is made only if you approve it.

You can start several chats and leave the page; the Workbench shows which are working and which wait for
your approval.

| Job          | Where to start it                                 | What you get                                                                                            |
| ------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Write code   | Workbench, or the button on a work item           | A plan, then a pull request on a new branch                                                             |
| Review code  | A pull request's page under Reviews               | What the change misses or gets wrong, compared with its work items. Posted on GitHub only if you say so |
| Autopilot    | The same page: tick the chores, then **Start**    | Fixes for failed checks and review comments, an updated branch, review requests, or GitHub's auto-merge |
| Signals      | Workbench: choose a project with intake turned on | The needs that come up most in its requests, with counts, keys and quotes                               |
| Documents    | **Docs**, which the agent can read and write      | Specs and plans next to the work                                                                        |
| Local agents | **Settings → Account → API tokens**               | Claude Code, Cursor, Codex and others working with this workspace through the [MCP server](mcp.md)      |

Autopilot goes through the chores once. After a fix, GitHub's checks take a while: tell the chat to
continue, or start it again, when they are done.

## Code

The agent needs your own GitHub token. Create a
[fine-grained token](https://github.com/settings/personal-access-tokens/new) for only the repositories
it may use, with **Contents** and **Pull requests** (read and write) and **Actions** (read), and add it
in **Settings → Account → AI agent**.

- It reaches only repositories connected under **Integrations** to a project you are a member of, even if
  the token opens more.
- It writes to new branches and to the branches of open pull requests: never to the default branch, and
  never to a fork.
- It cannot change `.github/`, because workflows run with the repository's secrets.
- It does not run code. GitHub's checks do, so read a change before you approve it: once committed, those
  checks run it.
- It cannot resolve merge conflicts, and it works with GitHub only.

## Where your data goes

- What you write, and what the agent looks up to answer it, goes to the company whose model you chose.
- With a GitHub token, the code and pull requests it reads go to that company too.
- The key is stored encrypted on the server and is never sent back to a browser.
- Chats are not stored on the server. They stay in the browser tab and end when it is closed or
  reloaded.
- Claude Opus 5.6 and Claude Fable 5.2 need an Anthropic account that allows 30-day data retention.
  When a safety check stops one of the larger Claude models, Anthropic may answer with another Claude
  model instead.

## Changing the list of models

The models are listed in [`apps/edge/src/agent/providers.ts`](../apps/edge/src/agent/providers.ts).
