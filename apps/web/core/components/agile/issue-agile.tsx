import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
import { planningButton } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import { AgileItemEditor } from "./item-editor";
import { AgileHistory } from "./history";
import { useAgileLabels } from "./labels";
import { AgileVote } from "./vote";

type Props = { workspaceSlug: string; projectId: string; issueId: string; disabled?: boolean };
export function IssueAgile({ workspaceSlug, projectId, issueId, disabled }: Props) {
  const { t } = useTranslation();
  const { kinds: agileKinds, severities } = useAgileLabels();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const item = useSWR(expanded && !disabled ? ["agile-item", workspaceSlug, projectId, issueId] : null, () =>
    agileService.item(workspaceSlug, projectId, issueId)
  );
  const config = useSWR(expanded && !disabled ? ["agile-config", workspaceSlug, projectId] : null, () =>
    agileService.config(workspaceSlug, projectId)
  );
  if (disabled) return null;
  return (
    <details
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="space-y-3 border-t border-subtle py-4"
    >
      <summary className="text-sm min-h-11 cursor-pointer font-medium text-primary">{t("agile.issue.title")}</summary>
      {expanded && (
        <div className="space-y-3 pt-3">
          {(item.isLoading || config.isLoading) && (
            <p role="status" className="text-sm text-secondary">
              {t("agile.issue.loading")}
            </p>
          )}
          {(item.error || config.error) && (
            <p role="alert" className="text-sm text-primary">
              {t("agile.issue.load_failed")}{" "}
              <button
                type="button"
                className={planningButton}
                onClick={() => {
                  void item.mutate();
                  void config.mutate();
                }}
              >
                {t("agile.issue.retry")}
              </button>
            </p>
          )}
          {item.data && config.data && (
            <>
              {editing ? (
                <AgileItemEditor
                  key={item.data.version}
                  workspaceSlug={workspaceSlug}
                  projectId={projectId}
                  item={item.data}
                  config={config.data}
                  onCancel={() => setEditing(false)}
                  onSaved={(saved) => {
                    void item.mutate(saved);
                    setEditing(false);
                  }}
                />
              ) : (
                <>
                  <p className="text-sm text-primary">
                    {agileKinds[item.data.kind]} ·{" "}
                    {t("agile.issue.severity", {
                      severity: severities[item.data.severity as keyof typeof severities] ?? item.data.severity,
                    })}
                    {item.data.total_role_points !== null
                      ? ` · ${t("agile.issue.points", { points: item.data.total_role_points })}`
                      : ""}
                  </p>
                  {item.data.blocked_note && (
                    <p className="text-sm break-words text-primary">
                      {t("agile.issue.blocked", { reason: item.data.blocked_note })}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button className={planningButton} type="button" onClick={() => setEditing(true)}>
                      {t("agile.issue.edit")}
                    </button>
                    <Link className={planningButton} to={`/${workspaceSlug}/projects/${projectId}/agile`}>
                      {t("agile.workbench.agile_planning")}
                    </Link>
                  </div>
                </>
              )}
              <AgileHistory
                key={item.data.version}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                issueId={issueId}
              />
              <AgileVote workspaceSlug={workspaceSlug} projectId={projectId} issueId={issueId} />
            </>
          )}
        </div>
      )}
    </details>
  );
}
