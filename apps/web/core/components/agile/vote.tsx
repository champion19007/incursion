import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
import { planningButton, planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";

export function AgileVote({
  workspaceSlug,
  projectId,
  issueId,
}: {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const vote = useSWR(["agile-vote", workspaceSlug, projectId, issueId], () =>
    agileService.votes(workspaceSlug, projectId, issueId)
  );
  async function toggle() {
    if (!vote.data) return;
    setBusy(true);
    setError("");
    try {
      await vote.mutate(await agileService.vote(workspaceSlug, projectId, issueId, vote.data.voted));
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-13 text-primary">
      {vote.data && (
        <div className="flex flex-wrap items-center gap-3">
          <p>{t("agile.vote.count", { count: vote.data.votes })}</p>
          <button
            className={planningButton}
            type="button"
            disabled={busy}
            aria-pressed={vote.data.voted}
            onClick={() => void toggle()}
          >
            {vote.data.voted ? t("agile.vote.remove") : t("agile.vote.add")}
          </button>
        </div>
      )}
      {vote.isLoading && <p role="status">{t("agile.vote.loading")}</p>}
      {vote.error && (
        <button className={planningButton} type="button" onClick={() => void vote.mutate()}>
          {t("agile.vote.retry")}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
