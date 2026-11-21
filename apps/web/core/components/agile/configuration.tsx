import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import type { AgileConfiguration, AgileField } from "@/services/agile.service";
import { agileButton as planningButton, agileInput as planningInput } from "./primitives";
import { useAgileLabels } from "./labels";
import { AgileConnections, AgilePortability, AgileRoles } from "./admin-tools";

type Props = { workspaceSlug: string; projectId: string; config: AgileConfiguration; onSaved: () => void };

export function AgileSettings({ workspaceSlug, projectId, config, onSaved }: Props) {
  const { t } = useTranslation();
  const { kinds: agileKinds } = useAgileLabels();
  const [draft, setDraft] = useState(config);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      setDraft(await agileService.saveConfig(workspaceSlug, projectId, draft));
      setNotice(t("agile.config.saved"));
      onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }
  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const data = new FormData(formElement);
    const collection = String(data.get("collection")) as
      | "lanes"
      | "estimation_roles"
      | "custom_fields"
      | "severities"
      | "issue_types";
    const name = String(data.get("name")).trim();
    const id = `p_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    if (draft[collection].some((option) => option.id === id)) {
      setError(t("agile.config.duplicate_id"));
      return;
    }
    const option: AgileField = { id, name, type: String(data.get("type")) as AgileField["type"] };
    if (option.type === "select")
      option.options = String(data.get("options"))
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean);
    setDraft((previous) => ({
      ...previous,
      [collection]: [...previous[collection], collection === "custom_fields" ? option : { id, name }],
    }));
    setError("");
    setNotice(t("agile.config.added_to_draft"));
    formElement.reset();
  }
  return (
    <section className="space-y-5" aria-label={t("agile.config.label")}>
      <h2 className="font-semibold text-primary">{t("agile.config.heading")}</h2>
      <p className="text-13 text-secondary">{t("agile.config.intro")}</p>
      <fieldset disabled={!config.can_configure || saving} className="space-y-5">
        {(["lanes", "estimation_roles", "custom_fields", "severities", "issue_types"] as const).map((collection) => (
          <section key={collection} className="space-y-2">
            <h3 className="font-medium text-primary">
              {collection === "lanes"
                ? t("agile.config.lanes")
                : collection === "estimation_roles"
                  ? t("agile.config.roles")
                  : collection === "issue_types"
                    ? t("agile.config.issue_types")
                    : collection === "severities"
                      ? t("agile.config.severities")
                      : t("agile.config.custom_fields")}
            </h3>
            {draft[collection].length === 0 && (
              <p className="text-13 text-secondary">{t("agile.config.none_configured")}</p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {draft[collection].map((option, index) => (
                <label key={option.id} className="block space-y-1 text-13 text-primary">
                  <input
                    aria-label={t("agile.config.name_for", { collection, id: option.id })}
                    className={planningInput}
                    value={option.name}
                    maxLength={80}
                    onChange={(event) =>
                      setDraft((previous) => ({
                        ...previous,
                        [collection]: previous[collection].map((value, position) =>
                          position === index ? { ...value, name: event.target.value } : value
                        ),
                      }))
                    }
                  />
                  {"type" in option && (
                    <span className="block text-12 text-secondary">
                      Type: {String(option.type)}
                      {option.options?.length ? ` · ${option.options.join(", ")}` : ""}
                    </span>
                  )}
                </label>
              ))}
            </div>
          </section>
        ))}
        <section className="space-y-3">
          <h3 className="font-medium text-primary">{t("agile.config.wip_by_state")}</h3>
          <p className="text-13 text-secondary">{t("agile.config.wip_hint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {draft.states
              .filter((state) => !["completed", "cancelled"].includes(state.group))
              .map((state) => (
                <label key={state.id} className="space-y-1 text-13 text-primary">
                  {state.name}
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={draft.wip_limits[state.id] ?? ""}
                    className={planningInput}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDraft((previous) => {
                        const limits = { ...previous.wip_limits };
                        if (value === "") delete limits[state.id];
                        else limits[state.id] = Number(value);
                        return { ...previous, wip_limits: limits };
                      });
                    }}
                  />
                </label>
              ))}
          </div>
        </section>
      </fieldset>
      <AgileRoles
        config={draft}
        onChange={(roles) => setDraft((previous) => ({ ...previous, roles }))}
        disabled={!config.can_configure || saving}
      />
      <fieldset disabled={!config.can_configure || saving} className="space-y-3">
        <legend className="text-13 font-medium">{t("agile.config.workflow_by_kind")}</legend>
        <p className="text-12 text-secondary">{t("agile.config.workflow_hint")}</p>
        {Object.entries(agileKinds).map(([kind, name]) => (
          <details key={kind} className="border-b border-subtle">
            <summary className="min-h-8 cursor-pointer">{name}</summary>
            <div className="flex flex-wrap gap-x-5 pb-3">
              {draft.states.map((state) => (
                <label key={state.id} className="flex min-h-8 items-center gap-2 text-13">
                  <input
                    type="checkbox"
                    checked={draft.workflows[kind as keyof typeof draft.workflows]?.includes(state.id) ?? true}
                    onChange={(event) =>
                      setDraft((previous) => {
                        const values =
                          previous.workflows[kind as keyof typeof previous.workflows] ??
                          previous.states.map((value) => value.id);
                        return {
                          ...previous,
                          workflows: {
                            ...previous.workflows,
                            [kind]: event.target.checked
                              ? [...values, state.id]
                              : values.filter((id) => id !== state.id),
                          },
                        };
                      })
                    }
                  />
                  {state.name}
                </label>
              ))}
            </div>
          </details>
        ))}
      </fieldset>
      {draft.lanes.length > 0 && (
        <details className="space-y-3">
          <summary className="min-h-8 cursor-pointer font-medium text-primary">{t("agile.config.wip_by_lane")}</summary>
          <div className="space-y-4">
            {[{ id: "_unassigned", name: t("agile.config.no_lane") }, ...draft.lanes].map((lane) => (
              <fieldset key={lane.id} disabled={!config.can_configure || saving} className="space-y-2">
                <legend className="text-13 font-medium text-primary">{lane.name}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {draft.states
                    .filter((state) => !["completed", "cancelled"].includes(state.group))
                    .map((state) => {
                      const key = `${lane.id}:${state.id}`;
                      return (
                        <label key={state.id} className="space-y-1 text-13 text-primary">
                          {state.name}
                          <input
                            type="number"
                            min="1"
                            max="10000"
                            className={planningInput}
                            value={draft.wip_limits[key] ?? ""}
                            onChange={(event) => {
                              const value = event.target.value;
                              setDraft((previous) => {
                                const limits = { ...previous.wip_limits };
                                if (value === "") delete limits[key];
                                else limits[key] = Number(value);
                                return { ...previous, wip_limits: limits };
                              });
                            }}
                          />
                        </label>
                      );
                    })}
                </div>
              </fieldset>
            ))}
          </div>
        </details>
      )}
      {config.can_configure && (
        <form
          onSubmit={add}
          className="space-y-3 rounded border border-strong p-4"
          aria-label={t("agile.config.add_setting_label")}
        >
          <h3 className="font-medium text-primary">{t("agile.config.add_setting")}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-13 text-primary">
              {t("agile.config.setting_group")}
              <select className={planningInput} name="collection">
                <option value="lanes">{t("agile.config.group_lanes")}</option>
                <option value="estimation_roles">{t("agile.config.group_roles")}</option>
                <option value="custom_fields">{t("agile.config.group_fields")}</option>
                <option value="severities">{t("agile.config.group_severities")}</option>
                <option value="issue_types">{t("agile.config.group_issue_types")}</option>
              </select>
            </label>
            <label className="space-y-1 text-13 text-primary">
              {t("agile.config.name")}
              <input required name="name" maxLength={80} className={planningInput} />
            </label>
            <label className="space-y-1 text-13 text-primary">
              {t("agile.config.property_type")}
              <select name="type" className={planningInput}>
                {["text", "multiline", "richtext", "number", "date", "url", "checkbox", "select"].map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-13 text-primary">
            {t("agile.config.choice_options")}
            <textarea name="options" rows={3} className={planningInput} />
            <span className="block text-12 text-secondary">{t("agile.config.options_hint")}</span>
          </label>
          <button type="submit" disabled={saving} className={planningButton}>
            {t("agile.config.add_to_configuration")}
          </button>
        </form>
      )}
      {config.can_configure && (
        <button type="button" disabled={saving} className={planningButton} onClick={() => void save()}>
          {saving ? t("agile.config.saving") : t("agile.config.save")}
        </button>
      )}
      {notice && (
        <p role="status" className="text-13 text-primary">
          {notice}
        </p>
      )}
      {error && (
        <div role="alert" className="space-y-2 text-13 text-primary">
          <p>{error}</p>
          <button
            type="button"
            className={planningButton}
            onClick={() => {
              setDraft(config);
              onSaved();
              setError("");
            }}
          >
            {t("agile.config.discard_draft")}
          </button>
        </div>
      )}
      {config.can_configure && (
        <div className="space-y-8 border-t border-subtle pt-8">
          <AgilePortability workspaceSlug={workspaceSlug} projectId={projectId} onChanged={onSaved} />
          <AgileConnections workspaceSlug={workspaceSlug} projectId={projectId} />
        </div>
      )}
    </section>
  );
}
