/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { API_BASE_URL } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { copyTextToClipboard } from "@plane/utils";

/** Copy-paste setup for MCP clients, pointing at this instance's /api/v1/mcp endpoint. */
export function McpSetup() {
  const { t } = useTranslation();
  // Same base as the rest of the API: the app may be served from another host than the API.
  const url = new URL("/api/v1/mcp", API_BASE_URL || window.location.origin).href;
  const snippets = [
    { label: t("account_settings.mcp.server_url"), text: url },
    {
      label: t("account_settings.mcp.claude_code"),
      text: `claude mcp add --transport http qwertyqas ${url} --header "Authorization: Bearer YOUR_TOKEN"`,
    },
    {
      label: t("account_settings.mcp.json_config"),
      text: JSON.stringify(
        { mcpServers: { qwertyqas: { url, headers: { Authorization: "Bearer YOUR_TOKEN" } } } },
        null,
        2
      ),
    },
  ];

  return (
    <section className="mt-12 border-t border-subtle pt-8">
      <h3 className="text-h5-semibold text-primary">{t("account_settings.mcp.title")}</h3>
      <p className="mt-1 text-body-sm-regular text-secondary">{t("account_settings.mcp.description")}</p>
      <div className="mt-6 flex flex-col gap-5">
        {snippets.map((snippet) => (
          <Snippet key={snippet.label} label={snippet.label} text={snippet.text} />
        ))}
      </div>
      <p className="mt-4 text-caption-md-regular text-tertiary">{t("account_settings.mcp.replace_token")}</p>
    </section>
  );
}

function Snippet({ label, text }: { label: string; text: string }) {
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
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-body-sm-medium text-secondary">{label}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="text-body-sm-medium text-secondary hover:text-primary"
          aria-live="polite"
        >
          {status === "copied"
            ? t("account_settings.mcp.copied")
            : status === "failed"
              ? t("account_settings.mcp.copy_failed")
              : t("account_settings.mcp.copy")}
        </button>
      </div>
      {/* Focusable, so a keyboard can scroll a long line. */}
      <pre
        tabIndex={0}
        aria-label={label}
        className="overflow-x-auto rounded-md border border-subtle bg-layer-1 p-3 text-caption-md-regular whitespace-pre text-primary"
      >
        {text}
      </pre>
    </div>
  );
}
