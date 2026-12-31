/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useState } from "react";
import { observer } from "mobx-react";
import useSWR, { mutate } from "swr";
import { MoveLeft, MoveRight, RefreshCw } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import type { IExportData } from "@incursion/types";
import { Table } from "@incursion/ui";
// components
import { SETTINGS_CARD } from "@/components/settings/section";
import { ImportExportSettingsLoader } from "@/components/ui/loader/settings/import-and-export";
// constants
import { EXPORT_SERVICES_LIST } from "@incursion/constants";
// services
import { IntegrationService } from "@/services/integrations";
// local imports
import { useExportColumns } from "./column";

const integrationService = new IntegrationService();

type Props = {
  workspaceSlug: string;
  cursor: string | undefined;
  per_page: number;
  setCursor: (cursor: string) => void;
};
type RowData = IExportData;
export const PrevExports = observer(function PrevExports(props: Props) {
  // props
  const { workspaceSlug, cursor, per_page, setCursor } = props;
  // state
  const [refreshing, setRefreshing] = useState(false);
  // hooks
  const { t } = useTranslation();
  const columns = useExportColumns();

  const { data: exporterServices } = useSWR(
    workspaceSlug && cursor ? EXPORT_SERVICES_LIST(workspaceSlug, cursor, `${per_page}`) : null,
    workspaceSlug && cursor ? () => integrationService.getExportsServicesList(workspaceSlug, cursor, per_page) : null
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await mutate(EXPORT_SERVICES_LIST(workspaceSlug, `${cursor}`, `${per_page}`));
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("Failed to refresh export services list", error);
    } finally {
      setRefreshing(false);
    }
  }, [workspaceSlug, cursor, per_page]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (
        Array.isArray(exporterServices?.results) &&
        exporterServices.results.some((service) => service.status === "processing")
      ) {
        handleRefresh();
      } else {
        clearInterval(interval);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [exporterServices, handleRefresh]);

  return (
    <div>
      <div className="flex items-center justify-between gap-3 pb-3">
        <h2 className="min-w-0 flex-1 text-16 font-semibold text-primary">
          {t("workspace_settings.settings.exports.previous_exports")}
        </h2>
        {(exporterServices?.prev_page_results || exporterServices?.next_page_results) && (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="lg"
              disabled={!exporterServices?.prev_page_results}
              onClick={() => exporterServices?.prev_page_results && setCursor(exporterServices?.prev_cursor)}
              prependIcon={<MoveLeft />}
            >
              {t("prev")}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              disabled={!exporterServices?.next_page_results}
              onClick={() => exporterServices?.next_page_results && setCursor(exporterServices?.next_cursor)}
              appendIcon={<MoveRight />}
            >
              {t("next")}
            </Button>
          </div>
        )}
        <Button
          variant="secondary"
          size="lg"
          className="shrink-0"
          onClick={handleRefresh}
          prependIcon={<RefreshCw className={refreshing ? "animate-spin" : ""} />}
        >
          {refreshing ? t("refreshing") : t("refresh_status")}
        </Button>
      </div>
      <div className="flex flex-col">
        {!exporterServices ? (
          <ImportExportSettingsLoader />
        ) : Array.isArray(exporterServices.results) && exporterServices.results.length > 0 ? (
          <div>
            <div className={`${SETTINGS_CARD} overflow-x-auto`}>
              <Table
                columns={columns}
                data={exporterServices.results}
                keyExtractor={(rowData: RowData) => rowData?.id ?? ""}
                tHeadClassName="border-b border-subtle"
                thClassName="text-left font-medium divide-x-0 text-placeholder"
                tBodyClassName="divide-y-0"
                tBodyTrClassName="divide-x-0 p-4 h-[40px] text-secondary"
                tHeadTrClassName="divide-x-0"
              />
            </div>
          </div>
        ) : (
          <EmptyStateCompact
            assetKey="export"
            title={t("settings_empty_state.exports.title")}
            description={t("settings_empty_state.exports.description")}
            rootClassName={`${SETTINGS_CARD} py-10`}
          />
        )}
      </div>
    </div>
  );
});
