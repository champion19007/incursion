// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { renderFormattedDate } from "@incursion/utils";
import { agileService } from "@/services/agile.service";
import { useAgileAction, useCanPlan } from "./planning-actions";
import { AgileHeading, AgilePage, EmptyState, ListLoading, LoadFailed, Pager } from "./primitives";

/** Work put away from the backlog and the board, newest first, each with a way back. */
export const AgileArchive = observer(function AgileArchive({
  workspaceSlug,
  projectId,
}: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const action = useAgileAction(workspaceSlug, projectId);
  const canPlan = useCanPlan(workspaceSlug, projectId);
  const archive = useSWR(["agile-archive", workspaceSlug, projectId, page], () =>
    agileService.archived(workspaceSlug, projectId, page)
  );
  return (
    <AgilePage>
      <AgileHeading title={t("agile.workbench.view_archive")} description={t("agile.backlog.archive_purpose")} />
      {archive.isLoading && <ListLoading />}
      {archive.error && !archive.data && (
        <LoadFailed message={t("agile.workbench.could_not_load_items")} onRetry={() => void archive.mutate()} />
      )}
      {archive.data?.count === 0 && (
        <EmptyState title={t("agile.workbench.no_archived_title")}>{t("agile.workbench.no_archived_body")}</EmptyState>
      )}
      {!!archive.data?.count && (
        <ul className="divide-y divide-subtle rounded-lg border border-subtle">
          {archive.data.results.map((item) => (
            <li key={item.id} className="flex min-h-12 items-center gap-3 px-4 py-2 text-13">
              <span className="shrink-0 text-12 text-tertiary tabular-nums">{item.identifier}</span>
              <Link
                to={`/${workspaceSlug}/browse/${item.identifier}/`}
                className="min-w-0 flex-1 truncate text-primary hover:underline"
              >
                {item.name}
              </Link>
              <span className="shrink-0 text-12 text-secondary max-sm:hidden">
                {t("agile.backlog.archived_on", { date: renderFormattedDate(item.archived_at) ?? "" })}
              </span>
              {canPlan && (
                <Button
                  variant="secondary"
                  size="lg"
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(
                      () => agileService.restore(workspaceSlug, projectId, item.id),
                      t("agile.workbench.item_restored", { identifier: item.identifier })
                    )
                  }
                >
                  {t("agile.workbench.restore")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} next={archive.data?.next_page} onPage={setPage} />
    </AgilePage>
  );
});
