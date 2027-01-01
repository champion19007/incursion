// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import useSWR from "swr";
import { API_BASE_URL } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { copyTextToClipboard } from "@incursion/utils";
import { BrandLogo } from "@/components/common/brand-logo";
import type { TBrand } from "@/components/common/brand-logo";
import { planningError } from "@/components/planning/styles";
import { HOSTS } from "@/components/reviews/reviews";
import { agileService } from "@/services/agile.service";
import { agileButton, agileField, agileInput } from "./primitives";
import { lookUpRepository, openApproval, RepositoryField, useRepositoryAccounts } from "./repository-field";

/** What each kind of connection is called; `slack` takes any of the three chat tools' addresses. */
const CONNECTIONS: Record<string, { name: string; logos: TBrand[] }> = {
  ...HOSTS,
  slack: { name: "Slack, Discord or Teams", logos: ["slack", "discord", "teams"] },
};

/** Where each chat tool gives out the address its messages are posted to. */
const CHAT_HELP: Record<string, { example: string; how: string }> = {
  Slack: {
    example: "https://hooks.slack.com/services/…",
    how: "In Slack, create an app, turn on Incoming Webhooks, choose Add New Webhook to Workspace, pick the channel, then copy the address.",
  },
  Discord: {
    example: "https://discord.com/api/webhooks/…",
    how: "In Discord, open the channel's settings, then Integrations, Webhooks and New Webhook, and copy its URL.",
  },
  "Microsoft Teams": {
    example: "https://….environment.api.powerplatform.com/…",
    how: "In Teams, open the channel's menu, choose Workflows, pick Send webhook alerts to a channel, and copy the address it gives you.",
  },
};

function ConnectionLogos({ provider }: { provider: string }) {
  return CONNECTIONS[provider]?.logos.map((brand) => <BrandLogo key={brand} brand={brand} className="size-7" />);
}

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-end gap-2">
      <label className={`${agileField} min-w-0 flex-1`}>
        {label}
        <input
          readOnly
          className={`${agileInput} font-mono`}
          value={value}
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        className={agileButton}
        aria-label={`Copy ${label}`}
        onClick={() =>
          void copyTextToClipboard(value).then(() => setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied" }))
        }
      >
        Copy
      </button>
    </div>
  );
}

/** One provider's connections and the form for another, under the `name` of its card on the Integrations page. */
export function AgileConnections({
  workspaceSlug,
  projectId,
  provider,
  name,
}: {
  workspaceSlug: string;
  projectId: string;
  provider: string;
  name: string;
}) {
  const chat = CHAT_HELP[name];
  const { t } = useTranslation();
  const connections = useSWR(["agile-connections", workspaceSlug, projectId], () =>
    agileService.connections(workspaceSlug, projectId)
  );
  const [repository, setRepository] = useState("");
  // The path its host could not find; connecting it again goes ahead, as it may be private.
  const [notFound, setNotFound] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    id: string;
    secret: string | null;
    receiver_path: string | null;
    provider: string;
  } | null>(null);
  const [added, setAdded] = useState(false);
  // GitHub takes the webhook from us once the person approves it there; other hosts need it pasted in.
  const accounts = useRepositoryAccounts(true);
  const approvable = (host?: string) => host === "github" && Boolean(accounts.data?.github.available);
  const approves = approvable(provider);
  const waiting = approvable(created?.provider) && !added;
  useEffect(() => {
    const channel = new BroadcastChannel("webhook");
    channel.addEventListener("message", () => setAdded(true));
    return () => channel.close();
  }, []);
  const approval = (id: string) =>
    `/api/auth/github/start?${new URLSearchParams({ purpose: "webhook", next_path: `/${workspaceSlug}/${id}` })}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const receiver = (path: string) => new URL(path, API_BASE_URL || window.location.origin).href;
  async function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    setCreated(null);
    setAdded(false);
    // Opened by the click itself: a window opened after waiting for the server is blocked.
    const approve = approves ? openApproval() : null;
    try {
      const typed = repository.trim();
      const known = Object.values(accounts.data ?? {}).some((account) => account.repositories?.includes(typed));
      const path = known || notFound === typed ? typed : await lookUpRepository(provider, typed);
      setNotFound(path === null ? typed : null);
      if (path === null) {
        approve?.close();
        return;
      }
      const connection = await agileService.createConnection(workspaceSlug, projectId, {
        provider,
        ...(provider === "slack" ? { webhook_url: String(data.get("webhook_url")) } : { repository: path }),
      });
      setCreated({ ...connection, provider });
      approve?.location.replace(approval(connection.id));
      form.reset();
      setRepository("");
      await connections.mutate();
    } catch (cause) {
      approve?.close();
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4" aria-label={t("agile.admin.providers_label")}>
      {connections.error && (
        <p role="alert">
          {t("agile.admin.connections_failed")}{" "}
          <button className={agileButton} onClick={() => void connections.mutate()}>
            {t("agile.admin.retry")}
          </button>
        </p>
      )}
      {connections.data
        ?.filter((connection) => connection.provider === provider)
        .map((connection) => (
          <details key={connection.id} className="rounded border border-subtle p-3">
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2.5 font-medium">
              <ConnectionLogos provider={connection.provider} />
              <span className="min-w-0 truncate">
                {connection.provider === "slack" ? CONNECTIONS.slack!.name : connection.repository}
              </span>
              <ChevronDown className="ml-auto size-4 shrink-0 text-tertiary" aria-hidden />
            </summary>
            {connection.receiver_path && (
              <p className="py-3 text-12 break-all">
                {t("agile.admin.receiver", { url: receiver(connection.receiver_path) })}
              </p>
            )}
            <div className="space-y-2 text-12 text-secondary">
              {connection.deliveries.length === 0 ? (
                <p>
                  {connection.provider === "slack"
                    ? t("agile.admin.slack_no_failures")
                    : t("agile.admin.no_deliveries")}
                </p>
              ) : (
                connection.deliveries.map((delivery) => (
                  <p key={`${delivery.created_at}:${delivery.event}`}>
                    {new Date(delivery.created_at).toLocaleString()} · {delivery.event} ·{" "}
                    {delivery.result.sent === false
                      ? delivery.result.error || `HTTP ${delivery.result.status}`
                      : delivery.result.sent
                        ? t("agile.admin.sent")
                        : t("agile.admin.changes", { count: delivery.result.changed ?? 0 })}
                  </p>
                ))
              )}
            </div>
            <button
              type="button"
              className={`${agileButton} mt-3`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await agileService.removeConnection(workspaceSlug, projectId, connection.id);
                  await connections.mutate();
                } catch (cause) {
                  setError(planningError(cause));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("agile.admin.disconnect")}
            </button>
          </details>
        ))}
      <form onSubmit={connect} className="space-y-3">
        {provider === "slack" ? (
          <label className={agileField}>
            {name} webhook address
            <input
              type="password"
              name="webhook_url"
              autoComplete="off"
              required
              className={agileInput}
              placeholder={chat?.example}
            />
            <span className="text-12 leading-5 text-secondary">
              {chat?.how} New work items, status changes and comments in this project are posted there.
            </span>
          </label>
        ) : (
          <RepositoryField
            key={provider}
            provider={provider}
            label={t("agile.admin.repository_path")}
            value={repository}
            onChange={setRepository}
          />
        )}
        {notFound !== null && notFound === repository.trim() && (
          <p role="alert" className="text-12 leading-5">
            {name} has no public repository called {notFound}. Check the spelling. If it is private
            {provider === "gitlab" && " or on your own server"}, connect it anyway: nothing arrives here if the name is
            wrong.
          </p>
        )}
        <button type="submit" disabled={busy} className={agileButton}>
          {notFound !== null && notFound === repository.trim()
            ? "Connect anyway"
            : approves
              ? "Connect"
              : t("agile.admin.add_connection")}
        </button>
        {approves && (
          <p className="text-12 leading-5 text-secondary">
            GitHub asks you to approve, then Incursion adds the webhook for you and gives the access back at once.
          </p>
        )}
      </form>
      {created && added && (
        <output className="block rounded border border-subtle p-4 text-13">
          Connected. {t("agile.admin.steps_reference")}
        </output>
      )}
      {created && waiting && (
        <div className="space-y-2 rounded border border-subtle p-4 text-13">
          <p>Approve it in the GitHub window to finish.</p>
          <button type="button" className={agileButton} onClick={() => openApproval(approval(created.id))}>
            Open GitHub again
          </button>
        </div>
      )}
      {created?.secret && created.receiver_path && !added && (
        <details open={!waiting} className="space-y-3 rounded border border-accent-subtle p-4">
          <summary className="cursor-pointer font-medium">
            {waiting ? "Or add the webhook yourself" : t("agile.admin.configure_webhook")}
          </summary>
          <CopyField label="URL" value={receiver(created.receiver_path)} />
          <CopyField label={t("agile.admin.webhook_secret")} value={created.secret} />
          <ol className="list-decimal space-y-1 pl-5 text-12">
            {[1, 2, 3].map((step) => (
              <li key={step}>{t(`agile.admin.steps_${created.provider}_${step}`)}</li>
            ))}
          </ol>
          <p className="text-12 text-secondary">{t("agile.admin.steps_reference")}</p>
          <p className="text-12 text-secondary">{t("agile.admin.webhook_hint")}</p>
          <button type="button" className={agileButton} onClick={() => setCreated(null)}>
            {t("agile.admin.done")}
          </button>
        </details>
      )}
      {error && (
        <p role="alert" className="text-13 text-danger-primary">
          {error}
        </p>
      )}
    </section>
  );
}
