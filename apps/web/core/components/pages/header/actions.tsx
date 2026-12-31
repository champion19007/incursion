/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import type { EPageStoreType } from "@/hooks/store";
// store
import type { TPageInstance } from "@/store/pages/base-page";
// local imports
import { PageOptionsDropdown } from "../editor/toolbar";
import { PageAccessDropdown } from "./access-dropdown";
import { PageArchivedBadge } from "./archived-badge";
import { PageCopyLinkControl } from "./copy-link-control";
import { PageFavoriteControl } from "./favorite-control";
import { PageOfflineBadge } from "./offline-badge";
import { PageLockControl } from "./lock-control";
import { PageShareControls } from "./share-controls";

type Props = {
  page: TPageInstance;
  storeType: EPageStoreType;
};

export const PageHeaderActions = observer(function PageHeaderActions(props: Props) {
  const { page, storeType } = props;

  return (
    <div className="flex items-center gap-1">
      <PageArchivedBadge page={page} />
      <PageOfflineBadge page={page} />
      <PageShareControls page={page} />
      <PageAccessDropdown page={page} />
      {/* On phones these are in the menu, so the title has room; a locked doc still shows its lock. */}
      <div className={page.is_locked ? undefined : "max-md:hidden"}>
        <PageLockControl page={page} />
      </div>
      <div className="flex items-center gap-1 max-md:hidden">
        <PageCopyLinkControl page={page} />
        <PageFavoriteControl page={page} />
      </div>
      <PageOptionsDropdown page={page} storeType={storeType} />
    </div>
  );
});
