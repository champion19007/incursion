/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";

type TProvider = "anthropic" | "openai" | "gemini";

type TAiSettings = {
  key: { configured: false } | { configured: true; provider: TProvider; model: string; last4: string };
  allowance: { used: number; limit: number; resets_at: number | null };
  built_in: boolean;
};

// Mirrors AI_PROVIDERS in apps/edge/src/ai.ts (the server picks the same model when the field is empty).
const PROVIDERS: Record<TProvider, { label: string; model: string; keyUrl: string }> = {
  anthropic: {
    label: "Claude (Anthropic)",
    model: "claude-opus-5-5",
    keyUrl: "https://platform.claude.com/settings/keys",
  },
  openai: { label: "OpenAI", model: "gpt-6-luna", keyUrl: "https://platform.openai.com/api-keys" },
  gemini: { label: "Gemini (Google)", model: "gemini-3.8-flash", keyUrl: "https://aistudio.google.com/apikey" },
};

const REFUSALS: Record<string, string> = {
  invalid_provider: "Choose Claude, OpenAI or Gemini.",
  api_key_required: "Paste the API key from your provider.",
  invalid_api_key: "That doesn't look like an API key. Copy it again from your provider.",
};

const url = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/ai/settings`;
const send = (slug: string, method: string, body?: unknown) =>
  fetch(url(slug), {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

const field = "w-full rounded-md border border-subtle bg-transparent px-3 py-1.5 text-13";
const section = "flex flex-col gap-3 rounded-lg border border-subtle p-4";

/** Workspace settings > AI assistant: the free allowance on the built-in model, and the workspace's own key. */
export function AiSettings({ workspaceSlug }: { workspaceSlug: string }) {
  const saved = useSWR(["workspace-ai-settings", workspaceSlug], async () => {
    const response = await fetch(url(workspaceSlug), { credentials: "same-origin" });
    if (!response.ok) throw new Error(`AI settings: ${response.status}`);
    return (await response.json()) as TAiSettings;
  });
  const [provider, setProvider] = useState<TProvider>("anthropic");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const settings = saved.data;
  const ownKey = settings?.key.configured ? settings.key : null;

  useEffect(() => {
    if (!ownKey) return;
    setProvider(ownKey.provider);
    setModel(ownKey.model === PROVIDERS[ownKey.provider].model ? "" : ownKey.model);
  }, [ownKey]);

  const save = async () => {
    setBusy(true);
    try {
      const response = await send(workspaceSlug, "PUT", { provider, model, api_key: apiKey });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Not saved",
          message: REFUSALS[body.error ?? ""] ?? "Please try again.",
        });
        return;
      }
      setApiKey("");
      await saved.mutate();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "AI key saved", message: "AI now runs on your account." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Remove the key? AI goes back to the free allowance on the built-in model.")) return;
    setBusy(true);
    try {
      await send(workspaceSlug, "DELETE");
      setModel("");
      await saved.mutate();
    } finally {
      setBusy(false);
    }
  };

  if (saved.error)
    return <p className="text-13 text-secondary">Couldn't load the AI settings. Check your connection and reload.</p>;
  if (!settings) return null;
  const { used, limit, resets_at } = settings.allowance;
  const keepsKey = ownKey?.provider === provider;

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section className={section}>
        <div>
          <h4 className="text-body-sm-medium text-primary">Free allowance</h4>
          <p className="text-caption-md-regular text-secondary">
            Every workspace gets {limit} AI requests a month on Incursion's built-in model, shared by all members.
          </p>
        </div>
        {ownKey ? (
          <p className="text-13 text-secondary">Your own key is in use, so the free allowance doesn't apply.</p>
        ) : !settings.built_in ? (
          <p className="text-13 text-secondary">
            This server has no built-in model. Add your own key below to turn AI on.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-13">
              <span className="text-primary">
                {used} of {limit} used
              </span>
              <span className="text-secondary">
                {resets_at
                  ? `Starts again ${new Date(resets_at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                  : "Nothing used yet"}
              </span>
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-layer-2"
              role="progressbar"
              aria-valuenow={used}
              aria-valuemax={limit}
              aria-label="Free AI requests used"
            >
              <div
                className="h-full rounded-full bg-accent-primary"
                style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <section className={section}>
        <div>
          <h4 className="text-body-sm-medium text-primary">Your own key</h4>
          <p className="text-caption-md-regular text-secondary">
            Add a Claude, OpenAI or Gemini API key to use AI without a limit. Requests are billed to your provider
            account. The key is encrypted, used only on the server, and never shown again.
          </p>
        </div>
        {ownKey && (
          <p className="text-13 text-primary">
            In use: {PROVIDERS[ownKey.provider].label}, {ownKey.model}, key ending {ownKey.last4}
          </p>
        )}
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="flex flex-col gap-1 text-12 text-secondary">
            Provider
            <select className={field} value={provider} onChange={(e) => setProvider(e.target.value as TProvider)}>
              {(Object.keys(PROVIDERS) as TProvider[]).map((key) => (
                <option key={key} value={key}>
                  {PROVIDERS[key].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-12 text-secondary">
            API key
            <input
              className={field}
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={keepsKey ? `Saved (ending ${ownKey.last4}). Leave empty to keep it.` : "Paste your key"}
            />
            <a className="text-accent-primary" href={PROVIDERS[provider].keyUrl} target="_blank" rel="noreferrer">
              Get a {PROVIDERS[provider].label} key
            </a>
          </label>
          <label className="flex flex-col gap-1 text-12 text-secondary">
            Model (optional)
            <input
              className={field}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={PROVIDERS[provider].model}
            />
          </label>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" type="submit" loading={busy} disabled={busy || (!apiKey && !keepsKey)}>
              Save key
            </Button>
            {ownKey && (
              <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void remove()}>
                Remove key
              </Button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
