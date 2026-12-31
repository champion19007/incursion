// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import type { AgileItem } from "@/services/agile.service";
import { agileButton, agileInput } from "./primitives";

/** Moves a work item and all its tasks to another project the person administers. */
export function AgileTransfer({
  workspaceSlug,
  projectId,
  item,
  onDone,
}: {
  workspaceSlug: string;
  projectId: string;
  item: AgileItem;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const targets = useSWR(open ? ["agile-transfer-targets", workspaceSlug, projectId, item.id] : null, () =>
    agileService.transferTargets(workspaceSlug, projectId, item.id)
  );
  return (
    <details className="mt-4 border-t border-subtle pt-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="min-h-8 cursor-pointer text-13">{t("agile.admin.transfer_heading")}</summary>
      <p className="text-12 leading-5 text-secondary">{t("agile.admin.transfer_hint")}</p>
      {targets.isLoading && <output className="block py-3 text-12">{t("agile.admin.loading_destinations")}</output>}
      {targets.error && (
        <p role="alert" className="py-3 text-12">
          {t("agile.admin.destinations_denied")}
        </p>
      )}
      {targets.data?.length === 0 && <p className="py-3 text-12 text-secondary">{t("agile.admin.no_destinations")}</p>}
      {Boolean(targets.data?.length) && (
        <div className="mt-3 flex gap-2">
          <select
            className={agileInput}
            aria-label={t("agile.admin.destination")}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">{t("agile.admin.choose_destination")}</option>
            {targets.data?.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name} ({project.identifier})
              </option>
            ))}
          </select>
          <button
            type="button"
            className={agileButton}
            disabled={!target || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await agileService.transfer(workspaceSlug, projectId, item, target);
                onDone(
                  t("agile.admin.transferred", {
                    count: result.transferred,
                    references: result.references.map((value) => `${value.before} → ${value.after}`).join(", "),
                  })
                );
              } catch (cause) {
                setError(planningError(cause));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t("agile.admin.transferring") : t("agile.admin.transfer")}
          </button>
        </div>
      )}
      {error && (
        <p className="mt-3 text-13 text-danger-primary" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
