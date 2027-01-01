/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import { APITokenService } from "@incursion/services";
// components
import { CreateApiTokenModal } from "@/components/api-token/modal/create-token-modal";
import { McpSetup } from "@/components/api-token/mcp-setup";
import { ApiTokenListItem } from "@/components/api-token/token-list-item";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD } from "@/components/settings/section";
// constants
import { API_TOKENS_LIST } from "@incursion/constants";

const apiTokenService = new APITokenService();

export const APITokensProfileSettings = observer(function APITokensProfileSettings() {
  // states
  const [isCreateTokenModalOpen, setIsCreateTokenModalOpen] = useState(false);
  // store hooks
  const { data: tokens, error, mutate } = useSWR(API_TOKENS_LIST, () => apiTokenService.list());
  // translation
  const { t } = useTranslation();

  return (
    <div className="size-full">
      <CreateApiTokenModal isOpen={isCreateTokenModalOpen} onClose={() => setIsCreateTokenModalOpen(false)} />
      <SettingsHeading
        title={t("account_settings.api_tokens.title")}
        description={t("account_settings.api_tokens.description")}
        control={
          <Button variant="primary" size="lg" onClick={() => setIsCreateTokenModalOpen(true)}>
            {t("workspace_settings.settings.api_tokens.add_token")}
          </Button>
        }
      />
      <div className="mt-6">
        {!tokens && <SettingsLoading error={error} onRetry={mutate} rows={2} />}
        {tokens?.length === 0 && (
          <EmptyStateCompact
            assetKey="token"
            title={t("settings_empty_state.tokens.title")}
            description={t("settings_empty_state.tokens.description")}
            rootClassName={`${SETTINGS_CARD} py-10`}
          />
        )}
        {!!tokens?.length && (
          <div className={SETTINGS_CARD}>
            {tokens.map((token) => (
              <ApiTokenListItem key={token.id} token={token} />
            ))}
          </div>
        )}
      </div>
      <McpSetup />
    </div>
  );
});
