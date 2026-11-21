import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import useSWR from "swr";
import type { GoalMetric, GoalMetricInput } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { planningButton, planningError, planningInput } from "./styles";

type Props = { workspaceSlug: string; projectId: string; goalId: string; canEdit: boolean };

function measure(value: string): string {
  return value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
}

export function GoalMetrics({ workspaceSlug, projectId, goalId, canEdit }: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<GoalMetric | null | undefined>();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const metrics = useSWR(expanded ? ["goal-metrics", workspaceSlug, projectId, goalId] : null, () =>
    planningService.metrics(workspaceSlug, projectId, goalId)
  );
  async function remove(id: string) {
    setBusy(true);
    setError(null);
    try {
      await planningService.removeMetric(workspaceSlug, projectId, goalId, id);
      setDeleting(null);
      setNotice(t("agile.planning.metric_deleted"));
      void metrics.mutate();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border-t border-subtle pt-3" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer text-13 font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2">
        Measured key results{metrics.data ? ` (${metrics.data.length})` : ""}
      </summary>
      {expanded && (
        <div className="mt-3 space-y-4">
          <p className="text-13 text-secondary">{t("agile.planning.metrics_intro")}</p>
          {notice && (
            <p role="status" className="text-13 text-primary">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="text-13 text-primary">
              {error}
            </p>
          )}
          {metrics.isLoading && (
            <p role="status" className="text-13 text-secondary">
              {t("agile.planning.loading_metrics")}
            </p>
          )}
          {metrics.error ? (
            <div role="alert" className="space-y-2 text-13 text-primary">
              <p>{t("agile.planning.metrics_failed")}</p>
              <button type="button" className={planningButton} onClick={() => void metrics.mutate()}>
                {t("agile.planning.retry_metrics")}
              </button>
            </div>
          ) : (
            metrics.data && (
              <>
                {metrics.data.length === 0 && (
                  <p className="text-13 text-secondary">{t("agile.planning.no_metrics")}</p>
                )}
                {metrics.data.map((metric) => (
                  <section
                    key={metric.id}
                    aria-label={t("agile.planning.metric_named", { name: metric.name })}
                    className="space-y-2 rounded border border-strong p-3"
                  >
                    <h3 className="font-medium break-words text-primary">{metric.name}</h3>
                    <p className="text-13 text-primary">
                      {measure(metric.current_value)} {metric.unit} · Target {measure(metric.target_value)}{" "}
                      {metric.unit} · {metric.progress_percent}%
                    </p>
                    <p className="text-13 text-secondary">
                      Starting value: {measure(metric.start_value)} {metric.unit}
                    </p>
                    <progress
                      aria-label={t("agile.planning.metric_progress", { name: metric.name })}
                      value={metric.progress_percent}
                      max={100}
                      className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-layer-2 [&::-moz-progress-bar]:bg-accent-primary [&::-webkit-progress-bar]:bg-layer-2 [&::-webkit-progress-value]:bg-accent-primary"
                    />
                    {canEdit &&
                      editing === undefined &&
                      (deleting === metric.id ? (
                        <div className="flex flex-wrap items-center gap-2 text-13 text-primary">
                          <p>{t("agile.planning.delete_metric_confirm")}</p>
                          <button
                            type="button"
                            disabled={busy}
                            className={planningButton}
                            onClick={() => void remove(metric.id)}
                          >
                            {t("agile.planning.confirm_delete")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className={planningButton}
                            onClick={() => setDeleting(null)}
                          >
                            {t("agile.planning.cancel_delete")}
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={planningButton}
                            aria-label={t("agile.planning.edit_metric_named", { name: metric.name })}
                            onClick={() => {
                              setEditing(metric);
                              setNotice("");
                            }}
                          >
                            {t("agile.planning.edit")}
                          </button>
                          <button
                            type="button"
                            className={planningButton}
                            aria-label={t("agile.planning.delete_metric_named", { name: metric.name })}
                            onClick={() => setDeleting(metric.id)}
                          >
                            {t("agile.planning.delete")}
                          </button>
                        </div>
                      ))}
                  </section>
                ))}
                {canEdit && editing === undefined && metrics.data.length < 20 && (
                  <button
                    type="button"
                    className={planningButton}
                    onClick={() => {
                      setEditing(null);
                      setNotice("");
                    }}
                  >
                    {t("agile.planning.add_metric")}
                  </button>
                )}
              </>
            )
          )}
          {canEdit && editing !== undefined && (
            <GoalMetricForm
              key={editing?.id ?? "new"}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              goalId={goalId}
              initial={editing ?? undefined}
              onCancel={() => setEditing(undefined)}
              onSaved={() => {
                setEditing(undefined);
                setNotice(t("agile.planning.metric_saved"));
                void metrics.mutate();
              }}
            />
          )}
        </div>
      )}
    </details>
  );
}

function GoalMetricForm({
  workspaceSlug,
  projectId,
  goalId,
  initial,
  onCancel,
  onSaved,
}: Omit<Props, "canEdit"> & { initial?: GoalMetric; onCancel: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data: GoalMetricInput = {
      name: String(form.get("name") ?? "").trim(),
      unit: String(form.get("unit") ?? "").trim(),
      start_value: String(form.get("start_value") ?? ""),
      target_value: String(form.get("target_value") ?? ""),
      current_value: String(form.get("current_value") ?? ""),
    };
    setSaving(true);
    setError(null);
    try {
      await planningService.saveMetric(workspaceSlug, projectId, goalId, data, initial?.id);
      onSaved();
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={save}
      aria-label={initial ? t("agile.planning.edit_metric") : t("agile.planning.new_metric")}
      className="space-y-3 rounded border border-strong p-3"
    >
      <fieldset disabled={saving} className="space-y-3">
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.measure_name")}
          <input name="name" required maxLength={255} defaultValue={initial?.name ?? ""} className={planningInput} />
        </label>
        <label className="block space-y-1 text-13 text-primary">
          {t("agile.planning.unit")}
          <input name="unit" maxLength={40} defaultValue={initial?.unit ?? ""} className={planningInput} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              { key: "start_value", label: t("agile.planning.start_value"), value: initial?.start_value ?? "0" },
              { key: "target_value", label: t("agile.planning.target_value"), value: initial?.target_value ?? "" },
              { key: "current_value", label: t("agile.planning.current_value"), value: initial?.current_value ?? "0" },
            ] as const
          ).map((field) => (
            <label key={field.key} className="block min-w-0 space-y-1 text-13 text-primary">
              {field.label}
              <input
                name={field.key}
                type="number"
                step="0.0001"
                min={-1e12}
                max={1e12}
                required
                defaultValue={field.value}
                className={planningInput}
              />
            </label>
          ))}
        </div>
        <p className="text-13 text-secondary">{t("agile.planning.metric_hint")}</p>
        {error && (
          <p role="alert" className="text-13 text-primary">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={planningButton}>
            {saving ? t("agile.config.saving") : t("agile.planning.save_metric")}
          </button>
          <button type="button" className={planningButton} onClick={onCancel}>
            {t("agile.planning.cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
