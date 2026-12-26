# MCP server

Incursion has a built-in [MCP](https://modelcontextprotocol.io) server, so AI tools such as Claude,
Cursor and Codex can read and change your work. It is part of the open server and needs no setup on
a self-hosted instance.

| Address                | What it offers                     |
| ---------------------- | ---------------------------------- |
| `/api/v1/mcp`          | All tools                          |
| `/api/v1/mcp/readonly` | Only the tools that look things up |

Every call runs as the person who connected the tool, with the same permission checks as the app. A
guest, or someone outside a project, gets the same refusals here as there.

## Connect a tool

Open **Settings → Integrations → AI tools**, or **Profile settings → Personal Access Tokens**, and
choose Connect. The tool opens with your server's address filled in, then sends you back to Incursion
once to choose **Allow**. There is no token to copy.

| Tool        | How                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude      | The Connect button, then Add and Connect. Works on the web, desktop and phone.                                                                                                                                                       |
| Cursor      | The Connect button, then Install.                                                                                                                                                                                                    |
| VS Code     | The Connect button, then Install.                                                                                                                                                                                                    |
| ChatGPT     | [Plugins](https://chatgpt.com/plugins) → the plus button → **Add custom MCP server**, with the address. Your plan or admin must allow it.                                                                                            |
| Claude Code | `claude mcp add --transport http incursion https://incursion.example/api/v1/mcp`, then `/mcp` to sign in                                                                                                                             |
| Codex       | `codex mcp add incursion --url https://incursion.example/api/v1/mcp`; if it does not ask you to sign in, `codex mcp login incursion`                                                                                                 |
| Antigravity | `agy mcp add incursion https://incursion.example/api/v1/mcp`, then `/mcp` → **Authenticate**. In the app: **Plugins** → **Installed** → the plus button beside **MCP Servers** → **Custom**, with the address, then **Authenticate** |

Replace `https://incursion.example` with your own address. A tool you allowed is in the list on the
Personal Access Tokens page: deleting it there disconnects it. A tool allowed to read only can do
nothing else, whichever address it uses. Its access also ends after 90 days without use.

Claude and ChatGPT connect from the internet, so they cannot reach a server on a private network. Use a
token and a tool on your computer there.

## Connect with a token instead

For scripts, private networks, and tools that cannot sign in. The read-only address limits what the AI
tool is offered, not what a token can do: a token still has the person's full access elsewhere.

Create a token in **Profile settings → Personal Access Tokens**. The same page shows each setup below
with your server's address filled in. Replace `https://incursion.example` with your own address.

A token is a password. Keep it out of files you commit, and delete it on that page to disconnect.

### Claude Code

```sh
claude mcp add --transport http incursion https://incursion.example/api/v1/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

Add `--scope user` before the name to use it in every folder. [Claude Code docs](https://code.claude.com/docs/en/mcp)

### Claude Desktop

In **Settings → Connectors**, add a custom connector with the address, choose **API key** as the
sign-in method, sent as `Authorization: Bearer`, and paste the token. On Team and Enterprise plans an
owner adds it. Claude connects from the internet, so for a server only your network can reach, use
`claude_desktop_config.json` and [`mcp-remote`](https://github.com/geelen/mcp-remote), a separate
open-source bridge that needs Node.js:

```json
{
  "mcpServers": {
    "incursion": {
      "command": "npx",
      "args": ["mcp-remote", "https://incursion.example/api/v1/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer YOUR_TOKEN" }
    }
  }
}
```

If that server uses plain `http` on a private network, also add `"--allow-http"` to `args`.

### Cursor

`~/.cursor/mcp.json`, or `.cursor/mcp.json` in one project:

```json
{
  "mcpServers": {
    "incursion": {
      "url": "https://incursion.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

### VS Code

**MCP: Add Server** in the Command Palette, or `.vscode/mcp.json`. VS Code asks for the token the
first time:

```json
{
  "inputs": [{ "type": "promptString", "id": "incursion-token", "description": "Incursion token", "password": true }],
  "servers": {
    "incursion": {
      "type": "http",
      "url": "https://incursion.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer ${input:incursion-token}" }
    }
  }
}
```

### Codex

`~/.codex/config.toml`, with the token in the environment variable `INCURSION_TOKEN`:

```toml
[mcp_servers.incursion]
url = "https://incursion.example/api/v1/mcp"
bearer_token_env_var = "INCURSION_TOKEN"
```

### Antigravity

`~/.gemini/config/mcp_config.json`, which the app, IDE and CLI share. [Antigravity docs](https://antigravity.google/docs/mcp)

```json
{
  "mcpServers": {
    "incursion": {
      "serverUrl": "https://incursion.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

### Windsurf (now Devin Desktop)

`~/.config/devin/mcp_config.json`, or `%APPDATA%\devin\mcp_config.json` on Windows:

```json
{
  "mcpServers": {
    "incursion": {
      "url": "https://incursion.example/api/v1/mcp",
      "transport": "http",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

## Tools

| Area                  | Look up                                                                              | Change                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| People and workspaces | `get_me`, `list_workspaces`, `get_workspace`, `list_workspace_members`               |                                                                                                                                |
| Projects              | `list_projects`, `get_project`, `list_project_members`, `list_states`, `list_labels` | `create_project`, `update_project`, `create_label`                                                                             |
| Work items            | `list_work_items`, `get_work_item`                                                   | `create_work_item`, `update_work_item`, `delete_work_item`, `create_relation`, `delete_relation`, `create_link`, `delete_link` |
| Comments              | `list_comments`                                                                      | `create_comment`, `update_comment`, `delete_comment`                                                                           |
| Intake                | `list_intake_items`                                                                  | `create_intake_item`, `update_intake_item`                                                                                     |
| Cycles and modules    | `list_cycles`, `list_modules`                                                        | `create_cycle`, `update_cycle`, `create_module`, `update_module`                                                               |
| Docs                  | `list_pages`, `get_page`                                                             | `create_page`, `update_page`                                                                                                   |
| Goals                 | `list_goals`                                                                         | `create_goal`, `update_goal`                                                                                                   |
| Initiatives           | `list_initiatives`, `get_initiative`                                                 | `create_initiative`, `update_initiative`, `create_initiative_update`, `create_milestone`, `update_milestone`                   |

- `list_work_items` searches and filters across every project the person is in. Use `assignee_id: "me"`
  for their own work and `kind: "epic"` for epics.
- A project can be named by its id or identifier (`WEB`), and a work item by its id or key (`WEB-42`).
- Cycles, modules, parents and epics are set with `update_work_item`.
- Descriptions, comments and docs take Markdown.
- `list_work_items`, `list_comments`, `list_intake_items`, `list_pages` and `list_goals` return 50
  results at a time (`limit`, up to 100) and a `next_cursor` when there are more.
- Attachments are listed with their work item, but files cannot be uploaded or downloaded here.

## Protocol

Streamable HTTP, answering with plain JSON and keeping no sessions. Version `2026-07-28` is
supported, and so are `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05` for clients that
start with `initialize`.

Sign-in is OAuth 2.1 with PKCE, as the MCP authorization specification describes it, or a personal
token. A tool finds everything from the `401` answer: `/.well-known/oauth-protected-resource/api/v1/mcp`,
then `/.well-known/oauth-authorization-server`. It identifies itself with a client ID metadata document
or registers at `/api/oauth/register`; there are no client secrets. Access tokens last an hour and are
renewed with a refresh token that changes each time. The scopes are `mcp` and `mcp:read`. An
integration that needs the REST API asks for `api`, which the approval page spells out. The code is in
`apps/edge/src/auth/oauth.ts`.

The code is in `apps/edge/src/mcp` (protocol and tools) and `apps/edge/src/workspace/mcp-queries.ts`
(reads). Writes go through `restSubmitOp`, or the same methods the app's initiative and doc pages use.
