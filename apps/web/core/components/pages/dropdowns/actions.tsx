/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { mutate as refresh } from "swr";
import {
  ArchiveRestoreIcon,
  Bell,
  BellOff,
  FileOutput,
  LockKeyhole,
  LockKeyholeOpen,
  Share2,
  Star,
} from "lucide-react";
// constants
import { EPageAccess } from "@plane/constants";
// plane editor
import { LinkIcon, CopyIcon, LockIcon, NewTabIcon, ArchiveIcon, TrashIcon, GlobeIcon } from "@plane/propel/icons";
// plane ui
import type { TContextMenuItem } from "@plane/ui";
import { ContextMenu, CustomMenu } from "@plane/ui";
// components
import { cn } from "@plane/utils";
import { DeletePageModal } from "@/components/pages/modals/delete-page-modal";
import { MovePageModal } from "@/components/pages/modals/move-page-modal";
import { SharePageModal } from "@/components/pages/modals/share-page-modal";
import { docApi, showDocError, useDocExtras } from "@/components/pages/navigation-pane/tab-panels/doc-extras";
// hooks
import { usePageOperations } from "@/hooks/use-page-operations";
// plane web hooks
import type { EPageStoreType } from "@/hooks/store";
import { usePageFlag } from "@/hooks/use-page-flag";
// store types
import type { TPageInstance } from "@/store/pages/base-page";

export type TPageActions =
  | "favorite"
  | "follow"
  | "full-screen"
  | "sticky-toolbar"
  | "copy-markdown"
  | "toggle-lock"
  | "toggle-access"
  | "open-in-new-tab"
  | "copy-link"
  | "make-a-copy"
  | "archive-restore"
  | "delete"
  | "version-history"
  | "analytics"
  | "export"
  | "move"
  | "share";

type Props = {
  extraOptions?: (TContextMenuItem & { key: TPageActions })[];
  optionsOrder: TPageActions[];
  page: TPageInstance;
  parentRef?: React.RefObject<HTMLElement>;
  storeType: EPageStoreType;
};

export const PageActions = observer(function PageActions(props: Props) {
  const { extraOptions, optionsOrder, page, parentRef, storeType } = props;
  // states
  const [deletePageModal, setDeletePageModal] = useState(false);
  const [movePageModal, setMovePageModal] = useState(false);
  const [sharePageModal, setSharePageModal] = useState(false);
  // params
  const { workspaceSlug } = useParams();
  // doc extras (follow status)
  const { data: docExtras, mutate: mutateDocExtras, path: docExtrasPath } = useDocExtras(page.id);
  // page flag
  const { isMovePageEnabled, isPageSharingEnabled } = usePageFlag({
    workspaceSlug: workspaceSlug?.toString() ?? "",
  });
  // page operations
  const { pageOperations } = usePageOperations({
    page,
  });
  // derived values
  const {
    access,
    archived_at,
    is_favorite,
    is_locked,
    canCurrentUserArchivePage,
    canCurrentUserChangeAccess,
    canCurrentUserDeletePage,
    canCurrentUserDuplicatePage,
    canCurrentUserFavoritePage,
    canCurrentUserLockPage,
    canCurrentUserMovePage,
    isCurrentUserOwner,
  } = page;

  const toggleFollow = useCallback(async () => {
    if (!docExtrasPath || !docExtras) return;
    const following = !docExtras.following;
    await mutateDocExtras({ ...docExtras, following }, { revalidate: false });
    try {
      await docApi(`${docExtrasPath}/follow`, "PUT", { following });
      if (workspaceSlug) void refresh(["followed-pages", workspaceSlug.toString()]);
    } catch (error) {
      await mutateDocExtras();
      showDocError("Could not change following", error);
    }
  }, [docExtras, docExtrasPath, mutateDocExtras, workspaceSlug]);

  // menu items
  const MENU_ITEMS = useMemo(
    function MENU_ITEMS() {
      const menuItems: (TContextMenuItem & { key: TPageActions })[] = [
        {
          key: "favorite",
          action: () => {
            pageOperations.toggleFavorite();
          },
          title: is_favorite ? "Unfavorite" : "Favorite",
          icon: Star,
          shouldRender: canCurrentUserFavoritePage,
        },
        {
          key: "follow",
          action: () => {
            void toggleFollow();
          },
          title: docExtras?.following ? "Unfollow" : "Follow",
          icon: docExtras?.following ? BellOff : Bell,
          shouldRender: Boolean(docExtras),
        },
        {
          key: "toggle-lock",
          action: () => {
            pageOperations.toggleLock();
          },
          title: is_locked ? "Unlock" : "Lock",
          icon: is_locked ? LockKeyholeOpen : LockKeyhole,
          shouldRender: canCurrentUserLockPage,
        },
        {
          key: "toggle-access",
          action: () => {
            pageOperations.toggleAccess();
          },
          title: access === EPageAccess.PUBLIC ? "Make private" : "Make public",
          icon: access === EPageAccess.PUBLIC ? LockIcon : GlobeIcon,
          shouldRender: canCurrentUserChangeAccess && !archived_at,
        },
        {
          key: "open-in-new-tab",
          action: pageOperations.openInNewTab,
          title: "Open in new tab",
          icon: NewTabIcon,
          shouldRender: true,
        },
        {
          key: "copy-link",
          action: pageOperations.copyLink,
          title: "Copy link",
          icon: LinkIcon,
          shouldRender: true,
        },
        {
          key: "make-a-copy",
          action: () => {
            pageOperations.duplicate();
          },
          title: "Duplicate",
          icon: CopyIcon,
          shouldRender: canCurrentUserDuplicatePage,
        },
        {
          key: "archive-restore",
          action: () => {
            pageOperations.toggleArchive();
          },
          title: archived_at ? "Restore" : "Archive",
          icon: archived_at ? ArchiveRestoreIcon : ArchiveIcon,
          shouldRender: canCurrentUserArchivePage,
        },
        {
          key: "delete",
          action: () => {
            setDeletePageModal(true);
          },
          title: "Delete",
          icon: TrashIcon,
          shouldRender: canCurrentUserDeletePage && !!archived_at,
        },
        {
          key: "move",
          action: () => setMovePageModal(true),
          title: "Move",
          icon: FileOutput,
          shouldRender: canCurrentUserMovePage && isMovePageEnabled && !archived_at && !is_locked,
        },
        {
          key: "share",
          action: () => setSharePageModal(true),
          title: "Share",
          icon: Share2,
          shouldRender: isPageSharingEnabled && isCurrentUserOwner && access === EPageAccess.PRIVATE && !archived_at,
        },
      ];
      if (extraOptions) {
        menuItems.push(...extraOptions);
      }
      return menuItems;
    },
    [
      extraOptions,
      is_favorite,
      canCurrentUserFavoritePage,
      docExtras,
      toggleFollow,
      is_locked,
      canCurrentUserLockPage,
      access,
      canCurrentUserChangeAccess,
      archived_at,
      canCurrentUserDuplicatePage,
      canCurrentUserArchivePage,
      canCurrentUserDeletePage,
      canCurrentUserMovePage,
      isMovePageEnabled,
      isPageSharingEnabled,
      isCurrentUserOwner,
      pageOperations,
    ]
  );
  // arrange options
  const arrangedOptions = useMemo<(TContextMenuItem & { key: TPageActions })[]>(
    () =>
      optionsOrder
        .map((key) => MENU_ITEMS.find((item) => item.key === key))
        .filter((item): item is TContextMenuItem & { key: TPageActions } => !!item),
    [optionsOrder, MENU_ITEMS]
  );

  return (
    <>
      <DeletePageModal
        isOpen={deletePageModal}
        onClose={() => setDeletePageModal(false)}
        page={page}
        storeType={storeType}
      />
      {isMovePageEnabled && (
        <MovePageModal
          isOpen={movePageModal}
          onClose={() => setMovePageModal(false)}
          page={page}
          storeType={storeType}
        />
      )}
      {isPageSharingEnabled && (
        <SharePageModal isOpen={sharePageModal} onClose={() => setSharePageModal(false)} page={page} />
      )}
      {parentRef && <ContextMenu parentRef={parentRef} items={arrangedOptions} />}
      <CustomMenu placement="bottom-end" optionsClassName="max-h-[90vh]" ellipsis closeOnSelect>
        {arrangedOptions.map((item) => {
          if (item.shouldRender === false) return null;
          return (
            <CustomMenu.MenuItem
              key={item.key}
              onClick={() => {
                item.action?.();
              }}
              className={cn("flex items-center gap-2", item.className)}
              disabled={item.disabled}
            >
              {item.customContent ?? (
                <>
                  {item.icon && <item.icon className="size-3" />}
                  {item.title}
                </>
              )}
            </CustomMenu.MenuItem>
          );
        })}
      </CustomMenu>
    </>
  );
});
