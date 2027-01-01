import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import { agileButton } from "./primitives";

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
            className={agileButton}
            type="button"
            disabled={busy}
            aria-pressed={vote.data.voted}
            onClick={() => void toggle()}
          >
            {vote.data.voted ? t("agile.vote.remove") : t("agile.vote.add")}
          </button>
        </div>
      )}
      {vote.isLoading && <output className="block">{t("agile.vote.loading")}</output>}
      {vote.error && (
        <button className={agileButton} type="button" onClick={() => void vote.mutate()}>
          {t("agile.vote.retry")}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
