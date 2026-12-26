import { useTranslation } from "@plane/i18n";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { ChevronDown } from "lucide-react";
import { API_BASE_URL } from "@plane/constants";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { copyTextToClipboard } from "@plane/utils";
import { BrandLogo, type TBrand } from "@/components/common/brand-logo";
import { planningError } from "@/components/planning/styles";
import { HOSTS } from "@/components/reviews/reviews";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileImportSummary, AgileItem } from "@/services/agile.service";
import { openApproval, RepositoryField, useRepositoryAccounts } from "./repository-field";
// Its buttons and fields are styled here, wherever the panel is shown (Agile page, Workspace settings > Import).
// oxlint-disable-next-line import/no-unassigned-import -- side-effect style registration
import "./workbench.css";

type Props = { workspaceSlug: string; projectId: string; onChanged: () => void };
const permissions = [
  "view_work",
  "create_work",
  "edit_work",
  "delete_work",
  "comment",
  "vote",
  "plan_sprints",
  "manage_wiki",
  "view_reports",
  "export",
];

export function AgileRoles({
  config,
  onChange,
  disabled,
}: {
  config: AgileConfiguration;
  onChange: (value: AgileConfiguration["roles"]) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <legend className="font-medium">{t("agile.admin.roles_heading")}</legend>
      <p className="text-12 leading-5 text-secondary">{t("agile.admin.roles_hint")}</p>
      {config.roles.map((role, index) => (
        <details key={role.id} className="rounded border border-subtle p-3">
          <summary className="min-h-8 cursor-pointer font-medium">
            {role.name}
            <span className="qa-count">{t("agile.admin.members_count", { count: role.members.length })}</span>
          </summary>
          <label className="qa-field mt-2">
            {t("agile.admin.role_name")}
            <input
              className="qa-input"
              value={role.name}
              maxLength={80}
              onChange={(event) =>
                onChange(
                  config.roles.map((value, position) =>
                    position === index ? { ...value, name: event.target.value } : value
                  )
                )
              }
            />
          </label>
          <div className="qa-form-grid mt-3">
            {permissions.map((permission) => (
              <label className="flex min-h-8 items-center gap-2 text-13" key={permission}>
                <input
                  type="checkbox"
                  disabled={permission === "view_work"}
                  checked={role.permissions.includes(permission)}
                  onChange={(event) =>
                    onChange(
                      config.roles.map((value, position) =>
                        position === index
                          ? {
                              ...value,
                              permissions: event.target.checked
                                ? [...value.permissions, permission]
                                : value.permissions.filter((key) => key !== permission),
                            }
                          : value
                      )
                    )
                  }
                />
                {t(`agile.admin.permissions.${permission}`)}
              </label>
            ))}
          </div>
          <h4 className="mt-4 text-13 font-medium">{t("agile.admin.assigned_members")}</h4>
          {config.members
            .filter((member) => member.role === 15)
            .map((member) => {
              const assignedElsewhere = config.roles.some(
                (other, position) => position !== index && other.members.includes(member.id)
              );
              return (
                <label key={member.id} className="flex min-h-8 items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={assignedElsewhere}
                    checked={role.members.includes(member.id)}
                    onChange={(event) =>
                      onChange(
                        config.roles.map((value, position) =>
                          position === index
                            ? {
                                ...value,
                                members: event.target.checked
                                  ? [...value.members, member.id]
                                  : value.members.filter((id) => id !== member.id),
                              }
                            : value
                        )
                      )
                    }
                  />
                  {member.name}
                  {assignedElsewhere ? " · Assigned to another role" : ""}
                </label>
              );
            })}
          {config.members.every((member) => member.role !== 15) && (
            <p className="py-3 text-12 text-secondary">{t("agile.admin.invite_hint")}</p>
          )}
          <button
            type="button"
            className="qa-button mt-3"
            onClick={() => onChange(config.roles.filter((_, position) => position !== index))}
          >
            {t("agile.admin.remove_role")}
          </button>
        </details>
      ))}
      <div className="flex gap-2">
        <input
          className="qa-input"
          aria-label={t("agile.admin.new_role")}
          placeholder={t("agile.admin.new_role")}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="button"
          className="qa-button"
          disabled={!name.trim() || config.roles.length >= 30}
          onClick={() => {
            onChange([
              ...config.roles,
              {
                id: `role_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`,
                name: name.trim(),
                permissions: ["view_work"],
                members: [],
              },
            ]);
            setName("");
          }}
        >
          {t("agile.admin.add_role")}
        </button>
      </div>
    </fieldset>
  );
}

export function AgilePortability({ workspaceSlug, projectId, onChanged }: Props) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<AgileImportSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [repository, setRepository] = useState("");
  const [token, setToken] = useState("");
  async function download(template: boolean) {
    setBusy(true);
    setError("");
    try {
      const blob = await agileService.exportPack(workspaceSlug, projectId, template);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = template ? "qwertyqas-project-template.json" : "qwertyqas-planning.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function upload(apply: boolean) {
    if (!file && !repository) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = file
        ? await agileService.importPack(workspaceSlug, projectId, file, apply)
        : await agileService.importGithub(workspaceSlug, projectId, repository.trim(), token.trim(), apply);
      if (apply) {
        setSummary(null);
        setNotice(t("agile.admin.imported", { items: result.items, sprints: result.sprints, pages: result.pages }));
        onChanged();
      } else setSummary(result);
    } catch (cause) {
      setSummary(null);
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4" aria-label={t("agile.admin.import_label")}>
      <h3 className="font-medium">{t("agile.admin.import_heading")}</h3>
      <p className="text-12 leading-5 text-secondary">{t("agile.admin.import_hint")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="qa-button" disabled={busy} onClick={() => void download(false)}>
          {t("agile.admin.export_pack")}
        </button>
        <button type="button" className="qa-button" disabled={busy} onClick={() => void download(true)}>
          {t("agile.admin.save_template")}
        </button>
      </div>
      <label className="qa-field">
        {t("agile.admin.import_file")}
        <input
          type="file"
          accept=".json,.csv,application/json,text/csv"
          className="qa-input"
          disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setSummary(null);
            setError("");
            setNotice("");
          }}
        />
        <span className="text-12 text-secondary">{t("agile.admin.import_limits")}</span>
        <span className="text-12 text-secondary">
          Also reads a Trello board export (JSON), and CSV exports from Jira, Asana and Pivotal Tracker.
        </span>
      </label>
      <details className="text-13">
        <summary className="cursor-pointer text-secondary">Import issues from GitHub</summary>
        <div className="mt-2 flex flex-col gap-2">
          <RepositoryField
            provider="github"
            label="GitHub repository"
            value={repository}
            disabled={busy || Boolean(file)}
            onChange={(value) => {
              setRepository(value);
              setSummary(null);
            }}
          />
          <input
            className="qa-input"
            aria-label="GitHub personal access token"
            type="password"
            autoComplete="off"
            placeholder="Personal access token with read access to issues"
            value={token}
            disabled={busy || Boolean(file)}
            onChange={(event) => setToken(event.target.value)}
          />
          <span className="text-12 text-secondary">
            The token is sent only to GitHub, from this browser, for this import. It is not saved.
          </span>
        </div>
      </details>
      <button
        type="button"
        className="qa-button"
        disabled={(!file && !(repository && token)) || busy}
        onClick={() => void upload(false)}
      >
        {busy ? t("agile.admin.working") : t("agile.admin.preview_import")}
      </button>
      {summary && (
        <div className="space-y-3 rounded border border-accent-subtle p-4">
          <h4 className="font-medium">{t("agile.admin.import_preview")}</h4>
          <p>
            {t("agile.admin.preview_summary", {
              items: summary.items,
              sprints: summary.sprints,
              pages: summary.pages,
              states: summary.states,
            })}
          </p>
          <ul className="list-disc space-y-2 pl-4 text-12 text-secondary">
            {[...new Set(summary.warnings)].map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          <button
            type="button"
            className="qa-button qa-button-primary"
            disabled={busy}
            onClick={() => void upload(true)}
          >
            {t("agile.admin.import_apply")}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="qa-blocked text-13">
          {error}
        </p>
      )}
      {notice && <output className="block text-13">{notice}</output>}
    </section>
  );
}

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
      <label className="qa-field min-w-0 flex-1">
        {label}
        <input
          readOnly
          className="qa-input font-mono"
          value={value}
          onFocus={(event) => event.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        className="qa-button"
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

/** `only` shows one provider's connections and form, under the `name` of its card on the Integrations page. */
export function AgileConnections({
  workspaceSlug,
  projectId,
  only,
  name = "",
}: Omit<Props, "onChanged"> & { only?: string; name?: string }) {
  const chat = CHAT_HELP[name];
  const { t } = useTranslation();
  const connections = useSWR(["agile-connections", workspaceSlug, projectId], () =>
    agileService.connections(workspaceSlug, projectId)
  );
  const [provider, setProvider] = useState(only ?? "github");
  const [repository, setRepository] = useState("");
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
      const connection = await agileService.createConnection(workspaceSlug, projectId, {
        provider,
        ...(provider === "slack"
          ? { webhook_url: String(data.get("webhook_url")) }
          : { repository: repository.trim() }),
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
      {!only && (
        <>
          <h3 className="font-medium">{t("agile.admin.providers_heading")}</h3>
          <p className="text-12 leading-5 text-secondary">{t("agile.admin.providers_hint")}</p>
        </>
      )}
      {connections.error && (
        <p role="alert">
          {t("agile.admin.connections_failed")}{" "}
          <button className="qa-button" onClick={() => void connections.mutate()}>
            {t("agile.admin.retry")}
          </button>
        </p>
      )}
      {connections.data
        ?.filter((connection) => !only || connection.provider === only)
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
              className="qa-button mt-3"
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
        <div className={only ? undefined : "qa-form-grid"}>
          {!only && (
            <label className="qa-field">
              {t("agile.admin.provider")}
              <select
                className="qa-input"
                value={provider}
                onChange={(event) => {
                  setProvider(event.target.value);
                  setRepository("");
                }}
              >
                {Object.entries(CONNECTIONS).map(([value, connection]) => (
                  <option key={value} value={value}>
                    {connection.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {provider === "slack" ? (
            <label className="qa-field">
              {chat ? `${name} webhook address` : t("agile.admin.slack_url")}
              <input
                type="password"
                name="webhook_url"
                autoComplete="off"
                required
                className="qa-input"
                placeholder={chat?.example ?? "https://hooks.slack.com/services/… (or a Discord or Teams webhook)"}
              />
              <span className="text-12 leading-5 text-secondary">
                {chat
                  ? `${chat.how} New work items, status changes and comments in this project are posted there.`
                  : t("agile.admin.slack_url_hint")}
              </span>
              {!chat && (
                <span className="text-12 leading-5 text-secondary">
                  Discord channel webhooks and Microsoft Teams Workflows webhooks work here too.
                </span>
              )}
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
        </div>
        <button type="submit" disabled={busy} className="qa-button">
          {approves ? "Connect" : t("agile.admin.add_connection")}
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
          <button type="button" className="qa-button" onClick={() => openApproval(approval(created.id))}>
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
          <button type="button" className="qa-button" onClick={() => setCreated(null)}>
            {t("agile.admin.done")}
          </button>
        </details>
      )}
      {error && (
        <p role="alert" className="qa-blocked text-13">
          {error}
        </p>
      )}
    </section>
  );
}

export function AgileTransfer({
  workspaceSlug,
  projectId,
  item,
  onDone,
}: {
  workspaceSlug: string;
  projectId: string;
  item: AgileItem;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const targets = useSWR(open ? ["agile-transfer-targets", workspaceSlug, projectId, item.id] : null, () =>
    agileService.transferTargets(workspaceSlug, projectId, item.id)
  );
  return (
    <details className="mt-4 border-t border-subtle pt-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="min-h-8 cursor-pointer text-13">{t("agile.admin.transfer_heading")}</summary>
      <p className="text-12 leading-5 text-secondary">{t("agile.admin.transfer_hint")}</p>
      {targets.isLoading && <output className="block py-3 text-12">{t("agile.admin.loading_destinations")}</output>}
      {targets.error && (
        <p role="alert" className="py-3 text-12">
          {t("agile.admin.destinations_denied")}
        </p>
      )}
      {targets.data?.length === 0 && <p className="py-3 text-12 text-secondary">{t("agile.admin.no_destinations")}</p>}
      {Boolean(targets.data?.length) && (
        <div className="mt-3 flex gap-2">
          <select
            className="qa-input"
            aria-label={t("agile.admin.destination")}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">{t("agile.admin.choose_destination")}</option>
            {targets.data?.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name} ({project.identifier})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="qa-button"
            disabled={!target || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await agileService.transfer(workspaceSlug, projectId, item, target);
                onDone(
                  t("agile.admin.transferred", {
                    count: result.transferred,
                    references: result.references.map((value) => `${value.before} → ${value.after}`).join(", "),
                  })
                );
              } catch (cause) {
                setError(planningError(cause));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t("agile.admin.transferring") : t("agile.admin.transfer")}
          </button>
        </div>
      )}
      {error && (
        <p className="qa-blocked mt-3 text-13" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
