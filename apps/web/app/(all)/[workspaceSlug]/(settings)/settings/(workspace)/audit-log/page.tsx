/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { WorkspacePageHead } from "@/components/core/page-title";
import { usePlan, workspaceApi } from "@/components/pro/plan";
import { ProOnly } from "@/components/pro/pro-only";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";

type TEntry = {
  seq: number;
  actor: string;
  action: string;
  entity: string;
  entity_id: string;
  project: string | null;
  fields: string[];
  at: number;
};
type TPage = { entries: TEntry[]; more: boolean };
type TSecurityEvent = { id: number; actor: string; action: string; detail: string; at: number };

const KINDS = [
  "work_item",
  "comment",
  "cycle",
  "module",
  "page",
  "project",
  "state",
  "label",
  "member",
  "project_member",
  "intake_item",
  "view",
  "estimate",
];
const select = "h-8 rounded-md border border-subtle bg-layer-2 px-2 text-13 max-md:h-10";
const CARD = "overflow-x-auto rounded-xl border border-subtle bg-layer-2";
/** Stored names that would not read as the setting they are. */
const NAMES: Record<string, string> = {
  archive_in: "auto-archive",
  close_in: "auto-close",
  close_state: "auto-close state",
  guest_view_all_features: "guest access",
  logo_props: "icon",
};
const words = (value: string) =>
  NAMES[value] ??
  value
    .replace(/_ids$/, "s")
    .replace(/_view$/, "_feature")
    .replace(/_(id|html|at)$/, "")
    .replaceAll("_", " ");
const notLoaded = (error: unknown) => {
  setToast({ type: TOAST_TYPE.ERROR, title: "This did not load", message: (error as Error).message });
};
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString();
const csvCell = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`;
const MAX_EXPORT_PAGES = 50;

/** Workspace settings > Audit log (admins): who changed what, and every change to how people join and sign in. */
function AuditLogPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const {
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const { joinedProjectIds, getProjectById } = useProject();
  const [filter, setFilter] = useState({ actor: "", entity: "", project: "" });
  const [older, setOlder] = useState<TEntry[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = (before?: number) => {
    const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value));
    if (before) query.set("before", String(before));
    return workspaceApi<TPage>(slug, `audit-log?${query.toString()}`);
  };
  const first = useSWR(isAdmin && slug ? ["audit-log", slug, filter] : null, () => load());
  const security = useSWR(
    isAdmin && slug ? ["security-events", slug] : null,
    async () => (await workspaceApi<{ events: TSecurityEvent[] }>(slug, "security-events")).events
  );
  const entries = [...(first.data?.entries ?? []), ...older];
  const hasMore = more ?? first.data?.more ?? false;

  const changeFilter = (key: keyof typeof filter, value: string) => {
    setOlder([]);
    setMore(null);
    setFilter({ ...filter, [key]: value });
  };

  const download = async () => {
    setExporting(true);
    try {
      const rows: TEntry[] = [];
      let page = await load();
      rows.push(...page.entries);
      for (let i = 1; page.more && i < MAX_EXPORT_PAGES; i++) {
        // oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
        page = await load(rows.at(-1)?.seq);
        rows.push(...page.entries);
      }
      const csv = [
        ["When (UTC)", "Who", "Action", "Kind", "ID", "Project", "Fields changed"],
        ...rows.map((row) => [
          new Date(row.at * 1000).toISOString(),
          row.actor,
          row.action,
          row.entity,
          row.entity_id,
          row.project ?? "",
          row.fields.join(" "),
        ]),
        ...(security.data ?? []).map((event) => [
          new Date(event.at * 1000).toISOString(),
          event.actor,
          event.action,
          "security",
          "",
          "",
          event.detail,
        ]),
      ];
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([csv.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" })
      );
      link.download = `audit-log-${slug}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      notLoaded(error);
    } finally {
      setExporting(false);
    }
  };

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView />;

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Audit log" />
      <div className="flex w-full flex-col gap-y-8">
        <SettingsHeading
          title="Audit log"
          description="Who changed what in this workspace for the last 30 days, and every change to how people join and sign in for the last year."
        />

        <section className="flex flex-col gap-2">
          <SettingsHeading
            variant="section"
            title="Security events"
            description="Changes to how people join and sign in."
          />
          {(!security.data || !first.data) && (
            <SettingsLoading
              error={security.error ?? first.error}
              onRetry={() => Promise.all([security.mutate(), first.mutate()])}
              rows={2}
            />
          )}
          {security.data?.length === 0 && (
            <p className="text-13 text-secondary">No changes to approved domains, single sign-on or SCIM yet.</p>
          )}
          {!!security.data?.length && (
            <div className={CARD}>
              <table className="w-full text-left text-13">
                <tbody className="divide-y divide-subtle">
                  {security.data.slice(0, 20).map((event) => (
                    <tr key={event.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-secondary">{when(event.at)}</td>
                      <td className="px-4 py-2.5">{event.actor}</td>
                      <td className="px-4 py-2.5">{event.action}</td>
                      <td className="px-4 py-2.5 text-secondary">{event.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-16 font-semibold text-primary">Changes to work</h2>
            <select
              aria-label="Who"
              className={select}
              value={filter.actor}
              onChange={(e) => changeFilter("actor", e.target.value)}
            >
              <option value="">Anyone</option>
              {(workspaceMemberIds ?? []).map((id) => (
                <option key={id} value={id}>
                  {getWorkspaceMemberDetails(id)?.member?.display_name ?? id}
                </option>
              ))}
            </select>
            <select
              aria-label="Kind"
              className={select}
              value={filter.entity}
              onChange={(e) => changeFilter("entity", e.target.value)}
            >
              <option value="">Everything</option>
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {words(kind)}
                </option>
              ))}
            </select>
            <select
              aria-label="Project"
              className={select}
              value={filter.project}
              onChange={(e) => changeFilter("project", e.target.value)}
            >
              <option value="">All projects</option>
              {(joinedProjectIds ?? []).map((id) => (
                <option key={id} value={id}>
                  {getProjectById(id)?.name ?? id}
                </option>
              ))}
            </select>
            <div className="ml-auto">
              <Button variant="secondary" size="lg" loading={exporting} onClick={() => void download()}>
                Download CSV
              </Button>
            </div>
          </div>
          {first.data && entries.length === 0 && (
            <p className={`${CARD} px-4 py-3.5 text-13 text-tertiary`}>No changes match.</p>
          )}
          {entries.length > 0 && (
            <div className={CARD}>
              <table className="w-full text-left text-13">
                <thead className="border-b border-subtle text-12 text-tertiary">
                  <tr>
                    <th className="px-4 py-2 font-medium">When</th>
                    <th className="px-4 py-2 font-medium">Who</th>
                    <th className="px-4 py-2 font-medium">What</th>
                    <th className="px-4 py-2 font-medium">Fields</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {entries.map((entry) => (
                    <tr key={entry.seq}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-secondary">{when(entry.at)}</td>
                      <td className="px-4 py-2.5">{entry.actor}</td>
                      <td className="px-4 py-2.5 first-letter:uppercase">
                        {entry.action}d {words(entry.entity)}
                        {entry.project && (
                          <span className="text-secondary">
                            {entry.entity === "project" ? " " : " in "}
                            {entry.project}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-secondary">
                        {entry.action === "update" ? entry.fields.map(words).join(", ") : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasMore && (
            <div>
              <Button
                variant="secondary"
                size="lg"
                onClick={async () => {
                  const page = await load(entries.at(-1)?.seq).catch(notLoaded);
                  if (!page) return;
                  setOlder([...older, ...page.entries]);
                  setMore(page.more);
                }}
              >
                Load older
              </Button>
            </div>
          )}
        </section>
      </div>
    </SettingsContentWrapper>
  );
}

const AuditLog = observer(AuditLogPage);

/** The log when the plan includes it, else how to get it. */
export default function Page() {
  const slug = useParams().workspaceSlug?.toString() ?? "";
  const { plan, error, reload, has } = usePlan(slug);
  if (!plan || has("audit_log"))
    return plan ? (
      <AuditLog />
    ) : (
      <SettingsContentWrapper>
        <SettingsHeading title="Audit log" description="Who changed what in this workspace." />
        <SettingsLoading className="mt-6" error={error} onRetry={reload} />
      </SettingsContentWrapper>
    );
  return (
    <SettingsContentWrapper>
      <SettingsHeading title="Audit log" description="Who changed what in this workspace." />
      <ProOnly workspaceSlug={slug} feature="audit_log">
        {null}
      </ProOnly>
    </SettingsContentWrapper>
  );
}
