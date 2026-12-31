/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useTranslation } from "@incursion/i18n";
import { EmptyStateDetailed } from "@incursion/propel/empty-state";

/** For data that could not be loaded, which says nothing about whether it exists. */
export function LoadFailed() {
  const { t } = useTranslation();
  return (
    <div className="grid h-full w-full place-items-center bg-surface-1">
      <EmptyStateDetailed
        title={t("common_empty_state.server_error.title")}
        description={t("common_empty_state.server_error.description")}
        assetKey="server-error"
        actions={[{ label: t("common_empty_state.server_error.cta_primary"), onClick: () => window.location.reload() }]}
      />
    </div>
  );
}
