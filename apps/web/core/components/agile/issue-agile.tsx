import { useState } from "react";
import { Link } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
import { ChevronRightIcon } from "@plane/propel/icons";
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
      className="group space-y-3 border-t border-subtle py-4"
    >
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-13 font-medium text-primary [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-3.5 text-tertiary transition-transform duration-150 group-open:rotate-90" />
        {t("agile.issue.title")}
      </summary>
      {expanded && (
        <div className="space-y-3 pt-3">
          {(item.isLoading || config.isLoading) && (
            <p role="status" className="text-13 text-secondary">
              {t("agile.issue.loading")}
            </p>
          )}
          {(item.error || config.error) && (
            <p role="alert" className="text-13 text-primary">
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
                  <p className="text-13 text-primary">
                    {agileKinds[item.data.kind]} ·{" "}
                    {t("agile.issue.severity", {
                      severity: severities[item.data.severity as keyof typeof severities] ?? item.data.severity,
                    })}
                    {item.data.total_role_points !== null
                      ? ` · ${t("agile.issue.points", { points: item.data.total_role_points })}`
                      : ""}
                  </p>
                  {item.data.blocked_note && (
                    <p className="text-13 break-words text-primary">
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
