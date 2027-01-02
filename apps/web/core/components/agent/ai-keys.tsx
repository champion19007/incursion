/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { FormEvent } from "react";
import { CircleCheck, ExternalLink } from "lucide-react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { askFirst } from "@/components/common/confirm";
import type { TAiProvider } from "./agent-chat";

const PATH = "/api/users/me/ai-keys";

/** The AI companies, their models, and which of them this person has a key for. */
export const useAiProviders = () =>
  useSWR<TAiProvider[]>(PATH, async () => {
    const response = await fetch(PATH, { credentials: "same-origin" });
    if (!response.ok) throw new Error("not loaded");
    return response.json();
  });

function ProviderKey({ provider, onChange }: { provider: TAiProvider; onChange: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputId = `ai-key-${provider.id}`;
  const isGitHub = provider.id === "github";
  const word = isGitHub ? "token" : "key";

  const request = async (method: "PUT" | "DELETE", body?: object) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${PATH}/${provider.id}`, {
        method,
        credentials: "same-origin",
        ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        const answer = (await response.json().catch(() => ({}))) as { message?: string };
        setError(answer.message ?? "That did not work. Try again.");
        return;
      }
      await onChange();
      setEditing(false);
    } catch {
      setError("Could not reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void request("PUT", { key: String(new FormData(event.currentTarget).get("key")) });
  };

  return (
    <li className="p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 grow">
          <p className="text-14 font-medium text-primary">{provider.name}</p>
          <p className="mt-0.5 text-13 leading-5 text-secondary">
            {provider.models.map((model) => model.name).join(", ") ||
              "Review and merge pull requests here, and let the agent work with your code."}
          </p>
        </div>
        {provider.hint && !editing ? (
          <div className="flex items-center gap-2">
            <span className="mr-1 flex items-center gap-1.5 text-13 text-secondary">
              <CircleCheck className="size-4 text-success-secondary" aria-hidden />
              {isGitHub ? "Token" : "Key"} ending in {provider.hint}
            </span>
            <Button variant="secondary" size="lg" onClick={() => setEditing(true)}>
              Replace
            </Button>
            <Button
              variant="secondary"
              size="lg"
              loading={busy}
              onClick={async () => {
                const yes = await askFirst({
                  title: `Remove ${provider.name} ${word}`,
                  content: isGitHub
                    ? "Reviews and the agent stop using it. You can add it again at any time."
                    : "The agent stops using it. You can add it again at any time.",
                  action: "Remove",
                });
                if (yes) void request("DELETE");
              }}
            >
              Remove
            </Button>
          </div>
        ) : (
          !editing && (
            <Button variant="secondary" size="lg" onClick={() => setEditing(true)}>
              Add {word}
            </Button>
          )
        )}
      </div>
      {editing && (
        <form onSubmit={save} className="mt-3">
          <label htmlFor={inputId} className="text-13 text-secondary">
            {provider.name} {isGitHub ? "access token" : "API key"}
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input
              id={inputId}
              name="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- it appears because the person pressed "Add key"
              autoFocus
              className="h-[30px] min-w-0 grow basis-60 rounded-md border border-subtle bg-layer-2 px-2.5 text-13 text-primary outline-none placeholder:text-placeholder focus:border-strong"
            />
            <Button type="submit" size="lg" loading={busy}>
              {busy ? "Checking…" : "Save"}
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
          <a
            href={provider.key_url}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-13 text-secondary underline underline-offset-2 hover:text-primary"
          >
            {isGitHub ? "Create a token on GitHub" : `Get a key from ${provider.name}`}
            <ExternalLink className="size-3" aria-hidden />
          </a>
          {isGitHub && (
            <p className="mt-1.5 text-13 leading-5 text-secondary">
              Choose only the repositories you want to use here. Give it “Contents” and “Pull requests” with read and
              write access, and “Actions” with read access.
            </p>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-13 text-danger-secondary">
          {error}
        </p>
      )}
    </li>
  );
}

/** Add, replace and remove your own keys: in Settings > AI agent, and on the AI agent page when one is missing. */
export function AiKeys({ only }: { only: "ai" | "github" }) {
  const { data: providers, error, mutate } = useAiProviders();
  if (error)
    return (
      <p role="alert" className="text-13 text-secondary">
        Could not load your keys.{" "}
        <button type="button" className="underline" onClick={() => void mutate()}>
          Try again
        </button>
      </p>
    );
  const shown = providers?.filter(({ id }) => (id === "github") === (only === "github"));
  if (!shown) return <div className="h-52 animate-pulse rounded-xl border border-subtle bg-layer-1" />;
  return (
    <div>
      <ul className="divide-y divide-subtle rounded-xl border border-subtle bg-layer-2 text-left">
        {shown.map((provider) => (
          <ProviderKey key={provider.id} provider={provider} onChange={() => mutate()} />
        ))}
      </ul>
      <p className="mt-3 text-left text-13 leading-5 text-secondary">
        {only === "github"
          ? "The token is encrypted on the server, used only for your own reviews and chats, and never shown again. It reaches only repositories connected to your projects, and the agent never commits to a default branch."
          : "Keys are encrypted on the server, used only for your own chats, and never shown again. The company bills you directly, and receives what you write and the data the agent looks up for you."}
      </p>
    </div>
  );
}
