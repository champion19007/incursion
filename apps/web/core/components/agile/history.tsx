import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
import { planningButton } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";

const fields = new Set([
  "kind",
  "issue_type",
  "severity",
  "blocked_note",
  "client_requirement",
  "team_requirement",
  "lane",
  "role_points",
  "attributes",
  "epic_ids",
  "state",
  "archived",
  "is_iocaine",
]);
type Props = { workspaceSlug: string; projectId: string; issueId: string };
export function AgileHistory({ workspaceSlug, projectId, issueId }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const history = useSWR(open ? ["agile-history", workspaceSlug, projectId, issueId, page] : null, () =>
    agileService.history(workspaceSlug, projectId, issueId, page)
  );
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="space-y-2">
      <summary className="text-sm min-h-11 cursor-pointer text-primary">{t("agile.history.title")}</summary>
      {open && (
        <div className="space-y-3">
          {history.isLoading && (
            <p role="status" className="text-sm text-secondary">
              {t("agile.history.loading")}
            </p>
          )}
          {history.error && (
            <p role="alert" className="text-sm text-primary">
              {t("agile.history.load_failed")}{" "}
              <button className={planningButton} type="button" onClick={() => void history.mutate()}>
                {t("agile.history.retry")}
              </button>
            </p>
          )}
          {history.data?.count === 0 && <p className="text-sm text-secondary">{t("agile.history.empty")}</p>}
          {history.data?.results.map((change) => (
            <article key={change.id} className="space-y-1 border-b border-subtle py-2">
              <p className="text-sm text-primary">
                {change.actor || t("agile.history.member")}:{" "}
                {Object.keys(change.changes)
                  .map((key) => (fields.has(key) ? t(`agile.history.fields.${key}`) : key))
                  .join(", ")}
              </p>
              <p className="text-xs text-secondary">
                {t("agile.history.version", { version: change.version })} ·{" "}
                {new Date(change.created_at).toLocaleString()}
              </p>
            </article>
          ))}
          <div className="flex gap-2">
            <button
              type="button"
              className={planningButton}
              disabled={page === 1}
              onClick={() => setPage((value) => value - 1)}
            >
              {t("agile.history.previous")}
            </button>
            <button
              type="button"
              className={planningButton}
              disabled={!history.data?.next_page}
              onClick={() => setPage((value) => value + 1)}
            >
              {t("agile.history.next")}
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
