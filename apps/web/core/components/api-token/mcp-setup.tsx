/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState, type ReactNode } from "react";
import { API_BASE_URL } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Tabs } from "@incursion/propel/tabs";
import { Checkbox } from "@incursion/ui";
import { copyTextToClipboard } from "@incursion/utils";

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
      key: "antigravity",
      name: "Antigravity",
      setups: [
        {
          hint: "antigravity",
          label: "mcp_config.json",
          text: pretty({ mcpServers: { incursion: { serverUrl: url, headers } } }),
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

/** Links that add Incursion to a tool, which then sends the person to our sign-in. In each tool's own format. */
export const connectLinks = (url: string) => ({
  claude: `https://claude.ai/customize/connectors?${new URLSearchParams({ modal: "add-custom-connector", connectorName: "Incursion", connectorUrl: url })}`,
  cursor: `cursor://anysphere.cursor-deeplink/mcp/install?name=incursion&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`,
  vscode: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "incursion", type: "http", url }))}`,
  chatgpt: "https://chatgpt.com/plugins",
});

/** Same base as the rest of the API: the app may be served from another host than the API. */
const addressOf = (readOnly: boolean) =>
  new URL(readOnly ? "/api/v1/mcp/readonly" : "/api/v1/mcp", API_BASE_URL || window.location.origin).href;

const LINK =
  "inline-flex h-8 shrink-0 items-center rounded-md border border-subtle px-3 text-body-xs-medium text-primary transition-colors hover:border-strong hover:bg-layer-1 focus-visible:border-strong";

/** Connects an AI tool in a click: the tool opens with Incursion filled in, then asks the person to sign in here. */
export function McpConnect() {
  const { t } = useTranslation();
  const [readOnly, setReadOnly] = useState(false);
  const url = addressOf(readOnly);
  const links = connectLinks(url);
  const tools = [
    { key: "claude", name: "Claude", href: links.claude },
    { key: "cursor", name: "Cursor", href: links.cursor },
    { key: "vscode", name: "VS Code", href: links.vscode },
    { key: "chatgpt", name: "ChatGPT", href: links.chatgpt },
  ];
  const commands = [
    { key: "claude_code", name: "Claude Code", text: `claude mcp add --transport http incursion ${url}` },
    { key: "codex", name: "Codex", text: `codex mcp add incursion --url ${url}` },
    { key: "antigravity", name: "Antigravity", text: `agy mcp add incursion ${url}` },
    { key: "other", name: t("account_settings.mcp.other"), text: url },
  ];
  return (
    <div>
      <ReadOnlyChoice id="mcp-connect-read-only" checked={readOnly} onChange={setReadOnly} />
      <ul className="mt-4 divide-y divide-subtle rounded-xl border border-subtle bg-layer-2">
        {tools.map(({ key, name, href }) => (
          <li key={key} className="flex items-center gap-4 p-4 max-sm:flex-wrap">
            <div className="min-w-44 flex-1">
              <h3 className="text-body-sm-medium text-primary">{name}</h3>
              <p className="text-body-xs-regular text-secondary">{t(`account_settings.mcp.connect_${key}`)}</p>
            </div>
            <a
              href={href}
              className={LINK}
              // An app's own link opens the app; a tab for it would stay empty.
              {...(href.startsWith("https:") ? { target: "_blank", rel: "noreferrer" } : {})}
              {...(key === "chatgpt" ? { onClick: () => void copyTextToClipboard(url).catch(() => undefined) } : {})}
            >
              {t(key === "chatgpt" ? "account_settings.mcp.open" : "account_settings.mcp.connect")}
              <span className="sr-only"> {name}</span>
            </a>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-col gap-5">
        {commands.map(({ key, name, text }) => (
          <Snippet key={key} hint={t(`account_settings.mcp.connect_${key}`)} label={name} text={text} />
        ))}
      </div>
      <p className="mt-4 text-13 text-secondary">{t("account_settings.mcp.connect_note")}</p>
    </div>
  );
}

function ReadOnlyChoice({ id, checked, onChange }: { id: string; checked: boolean; onChange: (on: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="mt-3 flex items-start gap-2">
      <Checkbox
        id={id}
        containerClassName="mt-0.5"
        checked={checked}
        onChange={() => onChange(!checked)}
        aria-describedby={`${id}-hint`}
      />
      <div>
        <label htmlFor={id} className="cursor-pointer text-body-sm-medium text-primary">
          {t("account_settings.mcp.read_only")}
        </label>
        <p id={`${id}-hint`} className="text-13 text-secondary">
          {t("account_settings.mcp.read_only_hint")}
        </p>
      </div>
    </div>
  );
}

/** Guides a person through connecting an AI tool to this instance's MCP address. */
export function McpSetup() {
  const { t } = useTranslation();
  const [readOnly, setReadOnly] = useState(false);
  const clients = clientSetups(addressOf(readOnly));

  return (
    <section className="mt-10">
      <h2 className="text-16 font-semibold text-primary">{t("account_settings.mcp.title")}</h2>
      <p className="mt-1 max-w-2xl text-13 leading-5 text-secondary">{t("account_settings.mcp.description")}</p>
      <p className="mt-1 max-w-2xl text-13 leading-5 text-secondary">{t("account_settings.mcp.example")}</p>
      <McpConnect />

      <details className="mt-8 border-t border-subtle pt-6">
        <summary className="cursor-pointer text-body-sm-medium text-primary">
          {t("account_settings.mcp.with_token")}
        </summary>
        <p className="mt-1 text-body-sm-regular text-secondary">{t("account_settings.mcp.with_token_hint")}</p>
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
            <ReadOnlyChoice id="mcp-read-only" checked={readOnly} onChange={setReadOnly} />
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
      </details>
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
