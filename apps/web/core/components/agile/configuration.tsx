// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { Link } from "react-router";
import { mutate } from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { planningError } from "@/components/planning/styles";
import { SettingsSection } from "@/components/settings/section";
import useReloadConfirmations from "@/hooks/use-reload-confirmation";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileKind } from "@/services/agile.service";
import { NamedList, PropertyList } from "./configuration-lists";
import { AgileRoles } from "./configuration-roles";
import { useAgileLabels } from "./labels";
import { AgileHeading, AgilePage, StateLabel } from "./primitives";

type Props = { workspaceSlug: string; projectId: string; config: AgileConfiguration };
type State = AgileConfiguration["states"][number];

const cell = "px-4 py-2 text-left text-13 font-normal text-primary";
const head = "px-4 py-2 text-left text-12 font-medium text-secondary";

/** How planning works in this project. Changes wait in a bar at the bottom until they are saved. */
export function AgileSettings({ workspaceSlug, projectId, config }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(config);
  const [saving, setSaving] = useState(false);
  const change = (part: Partial<AgileConfiguration>) => setDraft((previous) => ({ ...previous, ...part }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(config);
  const { setShowAlert } = useReloadConfirmations(dirty);
  const locked = !config.can_configure || saving;
  // A finished state has no limit: work is meant to pile up there.
  const active = draft.states.filter((state) => !["completed", "cancelled"].includes(state.group));

  const save = async () => {
    setSaving(true);
    try {
      const saved = await agileService.saveConfig(workspaceSlug, projectId, draft);
      setShowAlert(false);
      setToast({ type: TOAST_TYPE.SUCCESS, title: t("agile.config.saved") });
      await mutate(["agile-config", workspaceSlug, projectId], saved, { revalidate: false });
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.config.not_saved"), message: planningError(cause) });
    } finally {
      setSaving(false);
    }
  };
  // Lists hold what is saved already (it keeps its place, since work may use it) and what was added just now.
  const list = (key: "lanes" | "estimation_roles" | "issue_types" | "severities") => ({
    saved: config[key],
    items: draft[key],
    disabled: locked,
    onChange: (items: AgileConfiguration[typeof key]) => change({ [key]: items }),
  });

  return (
    <AgilePage wide={false}>
      <AgileHeading title={t("agile.workbench.view_settings")} description={t("agile.config.purpose")} />
      {!config.can_configure && (
        <p className="rounded-lg border border-subtle bg-layer-1 px-4 py-3 text-13 text-secondary">
          {t("agile.config.read_only")}
        </p>
      )}

      <SettingsSection className="mt-6" title={t("agile.config.lanes")} description={t("agile.config.lanes_hint")}>
        <NamedList
          {...list("lanes")}
          addLabel={t("agile.config.add_lane")}
          placeholder={t("agile.config.lane_example")}
          onChange={(lanes) => {
            // Limits set for a swimlane that was never saved leave with it.
            const kept = new Set(["_unassigned", ...lanes.map((lane) => lane.id)]);
            change({
              lanes,
              wip_limits: Object.fromEntries(
                Object.entries(draft.wip_limits).filter(([key]) => !key.includes(":") || kept.has(key.split(":")[0]!))
              ),
            });
          }}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.config.wip")} description={t("agile.config.wip_hint")}>
        <LimitTable states={active} lanes={draft.lanes} limits={draft.wip_limits} disabled={locked} onChange={change} />
      </SettingsSection>

      <SettingsSection title={t("agile.config.roles")} description={t("agile.config.roles_hint")}>
        <NamedList
          {...list("estimation_roles")}
          addLabel={t("agile.config.add_role")}
          placeholder={t("agile.config.role_example")}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.config.issue_types")} description={t("agile.config.issue_types_hint")}>
        <NamedList
          {...list("issue_types")}
          addLabel={t("agile.config.add_issue_type")}
          placeholder={t("agile.config.issue_type_example")}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.config.severities")} description={t("agile.config.severities_hint")}>
        <NamedList
          {...list("severities")}
          addLabel={t("agile.config.add_severity")}
          placeholder={t("agile.config.severity_example")}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.config.custom_fields")} description={t("agile.config.custom_fields_hint")}>
        <PropertyList
          saved={config.custom_fields}
          items={draft.custom_fields}
          disabled={locked}
          onChange={(custom_fields) => change({ custom_fields })}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.config.workflow_by_kind")} description={t("agile.config.workflow_hint")}>
        <WorkflowTable
          states={draft.states}
          workflows={draft.workflows}
          disabled={locked}
          onChange={(workflows) => change({ workflows })}
        />
      </SettingsSection>

      <SettingsSection title={t("agile.admin.roles_heading")} description={t("agile.admin.roles_hint")}>
        <AgileRoles config={draft} disabled={locked} onChange={(roles) => change({ roles })} />
      </SettingsSection>

      <p className="mt-10 text-13 text-secondary">
        {t("agile.config.elsewhere")}{" "}
        <Link className="font-medium text-primary underline" to={`/${workspaceSlug}/settings/imports`}>
          {t("agile.config.elsewhere_imports")}
        </Link>
        {" · "}
        <Link className="font-medium text-primary underline" to={`/${workspaceSlug}/settings/integrations`}>
          {t("agile.config.elsewhere_integrations")}
        </Link>
      </p>

      {dirty && (
        <div
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
          role="status"
          className="sticky bottom-0 z-10 mt-6 flex items-center justify-between gap-3 rounded-lg border border-strong bg-surface-1 px-4 py-3 shadow-raised-200"
        >
          <span className="text-13 font-medium text-primary">{t("agile.config.unsaved")}</span>
          <span className="flex gap-2">
            <Button variant="secondary" size="xl" disabled={saving} onClick={() => setDraft(config)}>
              {t("agile.config.discard")}
            </Button>
            <Button variant="primary" size="xl" loading={saving} onClick={() => void save()}>
              {t("agile.config.save")}
            </Button>
          </span>
        </div>
      )}
    </AgilePage>
  );
}

/** A limit per state for the whole board, and one more per swimlane when there are any. */
function LimitTable({
  states,
  lanes,
  limits,
  disabled,
  onChange,
}: {
  states: State[];
  lanes: AgileConfiguration["lanes"];
  limits: AgileConfiguration["wip_limits"];
  disabled: boolean;
  onChange: (part: Partial<AgileConfiguration>) => void;
}) {
  const { t } = useTranslation();
  const columns = [
    { id: "", name: t("agile.config.whole_board") },
    ...(lanes.length ? [{ id: "_unassigned", name: t("agile.config.no_lane") }, ...lanes] : []),
  ];
  const set = (key: string, value: string) => {
    const { [key]: _old, ...rest } = limits;
    onChange({ wip_limits: value === "" ? rest : { ...rest, [key]: Number(value) } });
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse">
        <thead>
          <tr className="border-b border-subtle">
            <th className={head}>{t("agile.workbench.state")}</th>
            {columns.map((column) => (
              <th key={column.id} className={head}>
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {states.map((state) => (
            <tr key={state.id} className="border-b border-subtle last:border-b-0">
              <th scope="row" className={cell}>
                <StateLabel name={state.name} color={state.color} />
              </th>
              {columns.map((column) => {
                const key = column.id ? `${column.id}:${state.id}` : state.id;
                return (
                  <td key={column.id} className={cell}>
                    <input
                      type="number"
                      min="1"
                      max="10000"
                      disabled={disabled}
                      aria-label={`${state.name}, ${column.name}`}
                      placeholder={t("agile.config.no_limit")}
                      value={limits[key] ?? ""}
                      onChange={(event) => set(key, event.target.value)}
                      className="h-8 w-24 rounded-md border border-subtle bg-layer-1 px-2.5 text-13 tabular-nums placeholder:text-placeholder focus-visible:border-accent-strong focus-visible:outline-none disabled:opacity-60"
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Which states each kind of work may go to. A kind nobody has narrowed may go anywhere. */
function WorkflowTable({
  states,
  workflows,
  disabled,
  onChange,
}: {
  states: State[];
  workflows: AgileConfiguration["workflows"];
  disabled: boolean;
  onChange: (workflows: AgileConfiguration["workflows"]) => void;
}) {
  const { t } = useTranslation();
  const { kinds } = useAgileLabels();
  const everywhere = states.map((state) => state.id);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse">
        <thead>
          <tr className="border-b border-subtle">
            <th className={head}>{t("agile.workbench.state")}</th>
            {Object.entries(kinds).map(([kind, name]) => (
              <th key={kind} className={head}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {states.map((state) => (
            <tr key={state.id} className="border-b border-subtle last:border-b-0">
              <th scope="row" className={cell}>
                <StateLabel name={state.name} color={state.color} />
              </th>
              {(Object.keys(kinds) as AgileKind[]).map((kind) => {
                const allowed = workflows[kind] ?? everywhere;
                const on = allowed.includes(state.id);
                return (
                  <td key={kind} className={cell}>
                    <input
                      type="checkbox"
                      aria-label={`${kinds[kind]}, ${state.name}`}
                      className="size-4 accent-(--bg-accent-primary)"
                      checked={on}
                      // Work has to be able to go somewhere, so the last one stays.
                      disabled={disabled || (on && allowed.length === 1)}
                      onChange={() => {
                        const next = everywhere.filter((id) => (id === state.id ? !on : allowed.includes(id)));
                        const { [kind]: _old, ...rest } = workflows;
                        onChange(next.length === everywhere.length ? rest : { ...rest, [kind]: next });
                      }}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
