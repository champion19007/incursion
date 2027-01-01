import { useTranslation } from "@incursion/i18n";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import type {
  AgileConfiguration,
  AgileItem,
  AgileKind,
  AgileProperties,
  AgileSeverity,
} from "@/services/agile.service";
import { useAgileLabels } from "./labels";
import { agileButton, agileField, agileHint, agileInput, agileTextarea } from "./primitives";
import { AgileRichProperty } from "./rich-property";

type Props = {
  workspaceSlug: string;
  projectId: string;
  item: AgileItem;
  config: AgileConfiguration;
  onSaved: (item: AgileItem) => void;
  onCancel: () => void;
};

export function AgileItemEditor({ workspaceSlug, projectId, item, config, onSaved, onCancel }: Props) {
  const { t } = useTranslation();
  const { kinds: agileKinds, severities: agileSeverities } = useAgileLabels();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [epicSearch, setEpicSearch] = useState("");
  const [epicPage, setEpicPage] = useState(1);
  const [epicIds, setEpicIds] = useState(item.epic_ids);
  const [kind, setKind] = useState(item.kind);
  const [richValues, setRichValues] = useState<Record<string, string>>({});
  const epics = useSWR(["agile-epics", workspaceSlug, projectId, epicSearch, epicPage], () =>
    agileService.epics(workspaceSlug, projectId, epicSearch, epicPage)
  );
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const rolePoints: AgileProperties["role_points"] = {};
    for (const role of config.estimation_roles) {
      const value = String(form.get(`role_${role.id}`) ?? "").trim();
      rolePoints[role.id] = value === "" ? null : value;
    }
    const attributes: AgileProperties["attributes"] = {};
    for (const field of config.custom_fields) {
      const value = form.get(`field_${field.id}`);
      attributes[field.id] =
        field.type === "richtext"
          ? (richValues[field.id] ?? item.attributes[field.id] ?? "")
          : field.type === "checkbox"
            ? value === "on"
            : value === ""
              ? null
              : String(value ?? "");
    }
    const data: AgileProperties = {
      version: item.version,
      kind,
      issue_type: String(form.get("issue_type") ?? item.issue_type),
      severity: String(form.get("severity")) as AgileSeverity,
      blocked_note: String(form.get("blocked_note") ?? ""),
      lane: String(form.get("lane") ?? ""),
      client_requirement: form.get("client_requirement") === "on",
      team_requirement: form.get("team_requirement") === "on",
      is_iocaine: form.get("is_iocaine") === "on",
      role_points: rolePoints,
      attributes,
      epic_ids: kind === "epic" ? [] : epicIds,
    };
    setSaving(true);
    setError("");
    try {
      onSaved(await agileService.saveItem(workspaceSlug, projectId, item.id, data));
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={save}
      className="flex flex-col gap-5"
      aria-label={t("agile.editor.label", { identifier: item.identifier })}
    >
      {item.parent_id && (kind === "story" || kind === "epic") && (
        <p className="text-13 text-primary">{t("agile.editor.promote_warning")}</p>
      )}
      <fieldset disabled={saving} className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={agileField}>
            {t("agile.editor.classification")}
            <select value={kind} onChange={(event) => setKind(event.target.value as AgileKind)} className={agileInput}>
              {Object.entries(agileKinds).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {kind === "issue" && config.issue_types.length > 0 && (
            <label className={agileField}>
              {t("agile.editor.issue_type")}
              <select name="issue_type" defaultValue={item.issue_type} className={agileInput}>
                <option value="">{t("agile.editor.unspecified")}</option>
                {config.issue_types.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={agileField}>
            {t("agile.editor.severity")}
            <select name="severity" defaultValue={item.severity} className={agileInput}>
              {Object.entries(agileSeverities).map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
              {config.severities.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
          <label className={agileField}>
            {t("agile.editor.swimlane")}
            <select name="lane" defaultValue={item.lane} className={agileInput}>
              <option value="">{t("agile.editor.no_lane")}</option>
              {config.lanes.map((lane) => (
                <option key={lane.id} value={lane.id}>
                  {lane.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={agileField}>
          {t("agile.editor.blocked_reason")}
          <textarea
            name="blocked_note"
            defaultValue={item.blocked_note}
            maxLength={5000}
            rows={2}
            className={agileTextarea}
          />
          <span className={agileHint}>{t("agile.editor.blocked_hint")}</span>
        </label>
        <div className="flex flex-wrap gap-5 text-13 text-primary">
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" name="client_requirement" defaultChecked={item.client_requirement} />
            {t("agile.editor.client_requirement")}
          </label>
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" name="team_requirement" defaultChecked={item.team_requirement} />
            {t("agile.editor.team_requirement")}
          </label>
          <label className="flex min-h-8 items-center gap-2">
            <input type="checkbox" name="is_iocaine" defaultChecked={item.is_iocaine} />
            {t("agile.editor.iocaine")}
          </label>
        </div>
        {config.estimation_roles.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-14 font-medium text-primary">{t("agile.editor.estimates")}</legend>
            <p className="text-12 text-secondary">{t("agile.editor.estimates_hint")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {config.estimation_roles.map((role) => (
                <label key={role.id} className={agileField}>
                  {role.name}
                  <input
                    name={`role_${role.id}`}
                    type="number"
                    min="0"
                    max="10000"
                    step="0.01"
                    defaultValue={item.role_points[role.id] ?? ""}
                    className={agileInput}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {kind !== "epic" && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-14 font-medium text-primary">{t("agile.editor.related_epics")}</legend>
            <p className="text-12 text-secondary">{t("agile.editor.epics_hint")}</p>
            {epicIds.length > 0 && (
              <div className="space-y-1">
                {epicIds.map((id) => (
                  <label key={id} className="flex min-h-8 items-center gap-2 text-13 break-all text-primary">
                    <input
                      type="checkbox"
                      checked
                      onChange={() => setEpicIds((previous) => previous.filter((value) => value !== id))}
                    />
                    {epics.data?.results.find((epic) => epic.id === id)?.name ?? t("agile.editor.epic_outside_page")}
                  </label>
                ))}
              </div>
            )}
            <label className={agileField}>
              {t("agile.editor.find_epics")}
              <input
                type="search"
                value={epicSearch}
                onChange={(event) => {
                  setEpicSearch(event.target.value);
                  setEpicPage(1);
                }}
                className={agileInput}
              />
            </label>
            {epics.isLoading && (
              <output className="block text-13 text-secondary">{t("agile.editor.loading_epics")}</output>
            )}
            {epics.error && (
              <p role="alert" className="text-13 text-primary">
                {t("agile.editor.epics_failed")}{" "}
                <button type="button" className={agileButton} onClick={() => void epics.mutate()}>
                  {t("agile.editor.retry")}
                </button>
              </p>
            )}
            {epics.data?.results
              .filter((epic) => epic.id !== item.id && !epicIds.includes(epic.id))
              .map((epic) => (
                <label key={epic.id} className="flex min-h-8 items-center gap-2 text-13 text-primary">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={() => setEpicIds((previous) => [...previous, epic.id])}
                  />
                  <span className="whitespace-nowrap">{epic.identifier}</span>: {epic.name}
                </label>
              ))}
            {epics.data?.count === 0 && <p className="text-13 text-secondary">{t("agile.editor.no_epics")}</p>}
            {(epicPage > 1 || epics.data?.next_page) && (
              <div className="flex gap-2">
                <button
                  className={agileButton}
                  type="button"
                  disabled={epicPage === 1}
                  onClick={() => setEpicPage((page) => page - 1)}
                >
                  {t("agile.editor.previous_epics")}
                </button>
                <button
                  type="button"
                  className={agileButton}
                  disabled={!epics.data?.next_page}
                  onClick={() => setEpicPage((page) => page + 1)}
                >
                  {t("agile.editor.next_epics")}
                </button>
              </div>
            )}
          </fieldset>
        )}
        {config.custom_fields.length > 0 && (
          <fieldset className="space-y-3">
            <legend className="mb-1 text-14 font-medium text-primary">{t("agile.editor.custom_properties")}</legend>
            {config.custom_fields.map((field) => (
              <label
                key={field.id}
                className={`text-13 text-primary ${field.type === "checkbox" ? "flex min-h-8 items-center gap-2" : "flex flex-col gap-1.5 font-medium"}`}
              >
                {field.type === "checkbox" && (
                  <input
                    type="checkbox"
                    name={`field_${field.id}`}
                    defaultChecked={item.attributes[field.id] === true}
                  />
                )}
                {field.name}
                {field.type === "select" ? (
                  <select
                    name={`field_${field.id}`}
                    defaultValue={String(item.attributes[field.id] ?? "")}
                    className={agileInput}
                  >
                    <option value="">{t("agile.editor.no_value")}</option>
                    {field.options?.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : field.type === "richtext" ? (
                  <AgileRichProperty
                    workspaceSlug={workspaceSlug}
                    projectId={projectId}
                    issueId={item.id}
                    fieldId={field.id}
                    value={String(item.attributes[field.id] ?? "")}
                    onChange={(value) => setRichValues((previous) => ({ ...previous, [field.id]: value }))}
                  />
                ) : field.type === "multiline" ? (
                  <textarea
                    name={`field_${field.id}`}
                    rows={3}
                    maxLength={10000}
                    defaultValue={String(item.attributes[field.id] ?? "")}
                    className={agileTextarea}
                  />
                ) : field.type !== "checkbox" ? (
                  <input
                    type={
                      field.type === "number"
                        ? "text"
                        : field.type === "date" || field.type === "url"
                          ? field.type
                          : "text"
                    }
                    inputMode={field.type === "number" ? "decimal" : undefined}
                    name={`field_${field.id}`}
                    maxLength={field.type === "url" ? 2000 : 1000}
                    defaultValue={String(item.attributes[field.id] ?? "")}
                    className={agileInput}
                  />
                ) : null}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <div role="alert" className="space-y-2 text-13 text-primary">
            <p>{error}</p>
            <button
              type="button"
              className={agileButton}
              onClick={async () => {
                setSaving(true);
                try {
                  onSaved(await agileService.item(workspaceSlug, projectId, item.id));
                } catch (cause) {
                  setError(planningError(cause));
                } finally {
                  setSaving(false);
                }
              }}
            >
              {t("agile.editor.discard_draft")}
            </button>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" size="xl" onClick={onCancel}>
            {t("agile.editor.cancel")}
          </Button>
          <Button type="submit" variant="primary" size="xl" loading={saving}>
            {t("agile.editor.save")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
