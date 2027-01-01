import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { CustomMenu } from "@incursion/ui";
import { AgileDialog, FormEnd, ProgressBar, agileField, agileHint, agileInput } from "@/components/agile/primitives";
import { askFirst } from "@/components/common/confirm";
import type { GoalMetric } from "@/services/planning.service";
import { planningService } from "@/services/planning.service";
import { planningError } from "./styles";
import { useSave } from "./use-save";

const MOST_METRICS = 20;

type Props = { workspaceSlug: string; projectId: string; goalId: string; canEdit: boolean };

/** "12.5000" as "12.5". */
const plain = (value: string) => (value.includes(".") ? value.replace(/\.?0+$/, "") : value);

/** The numbers a goal should move, from where they started to the target. */
export function GoalMetrics({ workspaceSlug, projectId, goalId, canEdit }: Props) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<GoalMetric | "new" | null>(null);
  const metrics = useSWR(["goal-metrics", workspaceSlug, projectId, goalId], () =>
    planningService.metrics(workspaceSlug, projectId, goalId)
  );
  const list = metrics.data ?? [];

  const remove = async (metric: GoalMetric) => {
    const yes = await askFirst({
      title: t("agile.planning.delete_metric"),
      content: t("agile.planning.delete_metric_body", { name: metric.name }),
      action: t("agile.planning.delete"),
    });
    if (!yes) return;
    try {
      await planningService.removeMetric(workspaceSlug, projectId, goalId, metric.id);
      await metrics.mutate();
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.planning.not_deleted"), message: planningError(cause) });
    }
  };

  return (
    <section aria-label={t("agile.planning.key_results")} className="flex min-w-0 flex-col gap-2 px-4 py-3">
      <h3 className="flex h-5 items-center justify-between gap-2 text-13 font-medium text-primary">
        {t("agile.planning.key_results")}
        {canEdit && metrics.data && list.length < MOST_METRICS && (
          <Button variant="ghost" size="sm" onClick={() => setEditing("new")}>
            {t("agile.planning.add_metric")}
          </Button>
        )}
      </h3>
      {metrics.error && !metrics.data && (
        <p role="alert" className="text-13 text-secondary">
          {t("agile.planning.metrics_failed")}{" "}
          <button type="button" className="underline hover:text-primary" onClick={() => void metrics.mutate()}>
            {t("agile.planning.retry")}
          </button>
        </p>
      )}
      {metrics.data && list.length === 0 && (
        <p className="text-13 text-tertiary">{t("agile.planning.metrics_intro")}</p>
      )}
      <ul className="flex flex-col gap-3">
        {list.map((metric) => (
          <li key={metric.id} className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <p className="flex items-baseline justify-between gap-3 text-13">
                <span className="truncate text-primary">{metric.name}</span>
                <span className="shrink-0 text-12 text-secondary tabular-nums">
                  {t("agile.planning.metric_now", {
                    current: plain(metric.current_value),
                    target: `${plain(metric.target_value)} ${metric.unit}`.trim(),
                  })}
                </span>
              </p>
              <ProgressBar
                label={t("agile.planning.metric_progress", { name: metric.name })}
                percent={metric.progress_percent}
              />
            </div>
            {canEdit && (
              <CustomMenu
                ellipsis
                closeOnSelect
                placement="bottom-end"
                ariaLabel={t("agile.planning.actions_for", { title: metric.name })}
              >
                <CustomMenu.MenuItem onClick={() => setEditing(metric)}>{t("agile.planning.edit")}</CustomMenu.MenuItem>
                <CustomMenu.MenuItem onClick={() => void remove(metric)}>
                  {t("agile.planning.delete")}
                </CustomMenu.MenuItem>
              </CustomMenu>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <AgileDialog
          title={t(editing === "new" ? "agile.planning.new_metric" : "agile.planning.edit_metric")}
          onClose={() => setEditing(null)}
        >
          <MetricForm
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            goalId={goalId}
            initial={editing === "new" ? undefined : editing}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              await metrics.mutate();
              setEditing(null);
            }}
          />
        </AgileDialog>
      )}
    </section>
  );
}

function MetricForm({
  workspaceSlug,
  projectId,
  goalId,
  initial,
  onCancel,
  onSaved,
}: Omit<Props, "canEdit"> & { initial?: GoalMetric; onCancel: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation();
  const { saving, error, save } = useSave(onSaved);
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    void save(() =>
      planningService.saveMetric(
        workspaceSlug,
        projectId,
        goalId,
        {
          name: text("name"),
          unit: text("unit"),
          start_value: text("start_value"),
          target_value: text("target_value"),
          current_value: text("current_value"),
        },
        initial?.id
      )
    );
  };
  const values = [
    { key: "start_value", value: plain(initial?.start_value ?? "0") },
    { key: "current_value", value: plain(initial?.current_value ?? "0") },
    { key: "target_value", value: plain(initial?.target_value ?? "") },
  ] as const;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <label className={agileField}>
          {t("agile.planning.measure_name")}
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
            autoFocus
            name="name"
            required
            pattern=".*\S.*"
            maxLength={255}
            placeholder={t("agile.planning.measure_example")}
            defaultValue={initial?.name ?? ""}
            className={agileInput}
          />
        </label>
        <label className={agileField}>
          {t("agile.planning.unit")}
          <input name="unit" maxLength={40} placeholder="%" defaultValue={initial?.unit ?? ""} className={agileInput} />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {values.map((field) => (
          <label key={field.key} className={agileField}>
            {t(`agile.planning.${field.key}`)}
            <input
              name={field.key}
              type="number"
              step="0.0001"
              min={-1e12}
              max={1e12}
              required
              defaultValue={field.value}
              className={agileInput}
            />
          </label>
        ))}
      </div>
      <p className={agileHint}>{t("agile.planning.metric_hint")}</p>
      <FormEnd error={error} saving={saving} label={t("agile.planning.save_metric")} onCancel={onCancel} />
    </form>
  );
}
