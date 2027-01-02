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

## On a work item

- **Hand it over**: choose **Hand it to the agent** beside **AI agent**, under the assignees. It reads the
  work item, tells you where it stands, and proposes what it can do itself.
- **Automate it**: in a project's automations, choose **Hand it to the AI agent** and write what it should
  do. It runs as the person who made the automation, on their key, and they get the chat and the approvals.
  Nobody else can change such an automation, only switch it off or delete it. All automations of one person
  together start the agent at most 25 times a day. It does not start on a work item where it still waits for
  an answer; **Recent runs** says why it did not start.
- **Mention it**: write `@Agent` and what you want in a comment. Only comments written in the app start it,
  never those from the API, an import or an automation's comment. Others can read the comment, but not the answer.

The agent then has a chat on the work item, one for each person. It works on after you close the page, and
you are notified when it needs your approval, finishes or stops. Everyone who can see the work item sees
who has the agent on it and how that stands; only you can read your chat, because the agent may quote
things the others have no access to. To share something, ask it to write a comment.

Deleting the chat takes the agent off the work item. Changes it already made stay.

## Instructions and skills

**Settings → Workspace → AI agent instructions** holds what the agent should know in every chat:

- **Instructions**, written by workspace admins, such as how your team writes bug reports. The agent follows
  them for everyone in the workspace, guests included. They do not widen what it can do: it still acts as
  the person it talks to, and asks before it changes anything.
- **Skills** are messages to reuse. Members add them, and change or delete their own; admins can change any.
  **Skills** next to the message box puts one in it, so you can read and change it before you send it.

Everyone in the workspace can read both, so keep secrets out of them. What the agent is told goes to the AI
company with the chat.

## Larger jobs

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
it may use, with **Contents**, **Pull requests** and **Issues** (read and write) and **Actions** (read), and
add it in **Settings → Account → AI agent**.

- It reaches only repositories connected under **Integrations** to a project you are a member of, even if
  the token opens more.
- It writes to new branches and to the branches of open pull requests: never to the default branch, and
  never to a fork.
- It cannot change `.github/`, because workflows run with the repository's secrets.
- It does not run code. GitHub's checks do, so read a change before you approve it: once committed, those
  checks run it.
- It cannot resolve merge conflicts, and it works with GitHub only.

### Other coding agents

The agent can also hand a work item to GitHub Copilot or Claude Code. Use the code button on a work item,
or **Other coding agents** on the Workbench. It writes the task, shows it to you, and opens a GitHub issue
once you approve. The other agent works from that issue and opens the pull request itself. Ask the chat how
far it is at any time.

| Agent          | What it needs                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| GitHub Copilot | A paid Copilot plan with its cloud agent turned on, and a token that can also write **Actions**                          |
| Claude Code    | Its [GitHub Action](https://code.claude.com/docs/en/github-actions) in the repository, set to run when issues are opened |

- Each is billed to the plan or key you or the repository have with that company, not through Incursion.
- Everyone who can see the repository can read the issue, so check the text before you approve it.
- Its rules are its own: what the limits above say about branches and files holds only for Incursion's agent.

## Where your data goes

- What you write, and what the agent looks up to answer it, goes to the company whose model you chose.
- With a GitHub token, the code and pull requests it reads go to that company too.
- The key is stored encrypted on the server and is never sent back to a browser.
- Chats on the Workbench are not stored on the server. They stay in the browser tab and end when it is
  closed or reloaded.
- Chats on a work item are stored with the workspace, including what the agent read, until you delete them,
  leave the workspace, or the work item is deleted. They are part of the workspace's backups.
- Claude Opus 5.6 and Claude Fable 5.2 need an Anthropic account that allows 30-day data retention.
  When a safety check stops one of the larger Claude models, Anthropic may answer with another Claude
  model instead.

## Changing the list of models

The models are listed in [`apps/edge/src/agent/providers.ts`](../apps/edge/src/agent/providers.ts).
