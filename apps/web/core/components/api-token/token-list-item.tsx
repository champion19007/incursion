/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { PROFILE_SETTINGS_TRACKER_ELEMENTS } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import type { IApiToken } from "@incursion/types";
import { renderFormattedDate, calculateTimeAgo, renderFormattedTime } from "@incursion/utils";
// components
import { DeleteApiTokenModal } from "@/components/api-token/delete-token-modal";
import { SettingsControlItem } from "@/components/settings/control-item";

type Props = {
  token: IApiToken;
};

export function ApiTokenListItem(props: Props) {
  const { token } = props;
  // states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  return (
    <>
      <DeleteApiTokenModal isOpen={deleteModalOpen} onClose={() => setDeleteModalOpen(false)} tokenId={token.id} />
      <SettingsControlItem
        title={
          <span className="flex items-center gap-2">
            <span className="min-w-0 truncate">{token.label}</span>
            {!token.is_active && (
              <span className="shrink-0 rounded-sm bg-layer-1 px-1.5 py-0.5 text-11 text-secondary">Expired</span>
            )}
          </span>
        }
        description={
          <>
            {token.description.trim() !== "" && <span className="block break-words">{token.description}</span>}
            {token.is_active
              ? token.expired_at
                ? `Expires ${renderFormattedDate(token.expired_at)} at ${renderFormattedTime(token.expired_at)}`
                : "Never expires"
              : `Expired ${calculateTimeAgo(token.expired_at)}`}
          </>
        }
        control={
          <Button
            variant="secondary"
            size="lg"
            aria-label={`Delete ${token.label}`}
            onClick={() => setDeleteModalOpen(true)}
            data-ph-element={PROFILE_SETTINGS_TRACKER_ELEMENTS.LIST_ITEM_DELETE_ICON}
          >
            Delete
          </Button>
        }
      />
    </>
  );
}
