/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState, type ReactNode } from "react";
import { API_BASE_URL } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Tabs } from "@plane/propel/tabs";
import { Checkbox } from "@plane/ui";
import { copyTextToClipboard } from "@plane/utils";

type TSetup = { hint: string; label: string; text: string };

const pretty = (value: object) => JSON.stringify(value, null, 2);

/** What to paste into each client, as its own documentation describes it (docs/mcp.md has the links). */
const clientSetups = (url: string): { key: string; name?: string; setups: TSetup[] }[] => {
  const headers = { Authorization: "Bearer YOUR_TOKEN" };
  return [
    {
      key: "claude_code",
      name: "Claude Code",
      setups: [
        {
          hint: "claude_code",
          label: "Terminal",
          text: `claude mcp add --transport http incursion ${url} --header "Authorization: Bearer YOUR_TOKEN"`,
        },
      ],
    },
    {
      key: "claude_desktop",
      name: "Claude Desktop",
      setups: [
        { hint: "claude_desktop", label: "URL", text: url },
        {
          hint: "claude_desktop_local",
          label: "claude_desktop_config.json",
          // No space after the colon: Claude Desktop on Windows splits arguments at spaces.
          text: pretty({
            mcpServers: {
              incursion: {
                command: "npx",
                args: ["mcp-remote", url, "--header", "Authorization:${AUTH_HEADER}"],
                env: { AUTH_HEADER: "Bearer YOUR_TOKEN" },
              },
            },
          }),
        },
      ],
    },
    {
      key: "cursor",
      name: "Cursor",
      setups: [{ hint: "cursor", label: "mcp.json", text: pretty({ mcpServers: { incursion: { url, headers } } }) }],
    },
    {
      key: "vscode",
      name: "VS Code",
      setups: [
        {
          hint: "vscode",
          label: "mcp.json",
          text: pretty({
            inputs: [{ type: "promptString", id: "incursion-token", description: "Incursion token", password: true }],
            servers: {
              incursion: { type: "http", url, headers: { Authorization: "Bearer ${input:incursion-token}" } },
            },
          }),
        },
      ],
    },
    {
      key: "codex",
      name: "Codex",
      setups: [
        {
          hint: "codex",
          label: "config.toml",
          text: `[mcp_servers.incursion]\nurl = "${url}"\nbearer_token_env_var = "INCURSION_TOKEN"`,
        },
      ],
    },
    {
      key: "windsurf",
      name: "Windsurf",
      setups: [
        {
          hint: "windsurf",
          label: "mcp_config.json",
          text: pretty({ mcpServers: { incursion: { url, transport: "http", headers } } }),
        },
      ],
    },
    {
      key: "other",
      setups: [{ hint: "other_hint", label: "HTTP", text: `${url}\nAuthorization: Bearer YOUR_TOKEN` }],
    },
  ];
};

/** Guides a person through connecting an AI tool to this instance's MCP address. */
export function McpSetup() {
  const { t } = useTranslation();
  const [readOnly, setReadOnly] = useState(false);
  // Same base as the rest of the API: the app may be served from another host than the API.
  const path = readOnly ? "/api/v1/mcp/readonly" : "/api/v1/mcp";
  const clients = clientSetups(new URL(path, API_BASE_URL || window.location.origin).href);

  return (
    <section className="mt-12 border-t border-subtle pt-8">
      <h2 className="text-16 font-semibold text-primary">{t("account_settings.mcp.title")}</h2>
      <p className="mt-1 text-body-sm-regular text-secondary">{t("account_settings.mcp.description")}</p>
      <p className="mt-1 text-body-sm-regular text-tertiary">{t("account_settings.mcp.example")}</p>

      <ol className="mt-6 flex flex-col gap-8">
        <Step
          number={1}
          title={t("account_settings.mcp.step_token")}
          hint={t("account_settings.mcp.step_token_hint")}
        />
        <Step
          number={2}
          title={t("account_settings.mcp.step_client")}
          hint={t("account_settings.mcp.step_client_hint")}
        >
          <div className="mt-3 flex items-start gap-2">
            <Checkbox
              id="mcp-read-only"
              containerClassName="mt-0.5"
              checked={readOnly}
              onChange={() => setReadOnly(!readOnly)}
              aria-describedby="mcp-read-only-hint"
            />
            <div>
              <label htmlFor="mcp-read-only" className="cursor-pointer text-body-sm-medium text-primary">
                {t("account_settings.mcp.read_only")}
              </label>
              <p id="mcp-read-only-hint" className="text-caption-md-regular text-tertiary">
                {t("account_settings.mcp.read_only_hint")}
              </p>
            </div>
          </div>
          <Tabs defaultValue="claude_code" className="mt-4 h-auto">
            <Tabs.List>
              {clients.map(({ key, name }) => (
                <Tabs.Trigger key={key} value={key} className="px-2.5 whitespace-nowrap">
                  {name ?? t("account_settings.mcp.other")}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {clients.map(({ key, setups }) => (
              <Tabs.Content key={key} value={key} className="mt-4 flex flex-col gap-5">
                {setups.map(({ hint, label, text }) => (
                  <Snippet key={hint} hint={t(`account_settings.mcp.${hint}`)} label={label} text={text} />
                ))}
              </Tabs.Content>
            ))}
          </Tabs>
        </Step>
        <Step
          number={3}
          title={t("account_settings.mcp.step_check")}
          hint={t("account_settings.mcp.step_check_hint")}
        />
      </ol>
    </section>
  );
}

function Step({
  number,
  title,
  hint,
  children,
}: {
  number: number;
  title: string;
  hint: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center rounded-full border border-subtle bg-layer-1 text-caption-md-medium text-secondary"
      >
        {number}
      </span>
      {/* min-w-0 lets the tabs scroll and the snippets wrap instead of widening the page. */}
      <div className="min-w-0 flex-1">
        <h4 className="text-body-sm-medium text-primary">{title}</h4>
        <p className="mt-0.5 text-body-sm-regular text-secondary">{hint}</p>
        {children}
      </div>
    </li>
  );
}

function Snippet({ hint, label, text }: { hint: string; label: string; text: string }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await copyTextToClipboard(text);
      setStatus("copied");
      setTimeout(() => setStatus("idle"), 1500);
    } catch {
      setStatus("failed");
    }
  };
  return (
    <div>
      <p className="mb-2 text-body-sm-regular text-secondary">{hint}</p>
      <div className="overflow-hidden rounded-md border border-subtle bg-layer-1">
        <div className="flex items-center justify-between gap-3 border-b border-subtle px-3 py-1.5">
          <span className="text-caption-md-medium text-tertiary">{label}</span>
          <button
            type="button"
            onClick={() => void copy()}
            className="text-caption-md-medium text-secondary hover:text-primary"
            aria-live="polite"
          >
            {status === "copied"
              ? t("account_settings.mcp.copied")
              : status === "failed"
                ? t("account_settings.mcp.copy_failed")
                : t("account_settings.mcp.copy")}
          </button>
        </div>
        <pre className="p-3 text-caption-md-regular break-words whitespace-pre-wrap text-primary">{text}</pre>
      </div>
    </div>
  );
}
