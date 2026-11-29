/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Filter } from "lucide-react";
// plane imports
import { EditIcon, TrashIcon } from "@plane/propel/icons";
import { CustomMenu } from "@plane/ui";
import { truncateText } from "@plane/utils";
// hooks
import { useGlobalView } from "@/hooks/store/use-global-view";
// local imports
import { DeleteGlobalViewModal } from "./delete-view-modal";
import { CreateUpdateWorkspaceViewModal } from "./modal";

type Props = { viewId: string };

export const GlobalViewListItem = observer(function GlobalViewListItem(props: Props) {
  const { viewId } = props;
  // states
  const [updateViewModal, setUpdateViewModal] = useState(false);
  const [deleteViewModal, setDeleteViewModal] = useState(false);
  // router
  const { workspaceSlug } = useParams();
  // store hooks
  const { getViewDetailsById } = useGlobalView();
  // derived data
  const view = getViewDetailsById(viewId);

  if (!view) return null;

  return (
    <>
      <CreateUpdateWorkspaceViewModal data={view} isOpen={updateViewModal} onClose={() => setUpdateViewModal(false)} />
      <DeleteGlobalViewModal data={view} isOpen={deleteViewModal} onClose={() => setDeleteViewModal(false)} />
      <div className="group relative flex flex-col gap-3 rounded-lg border border-subtle bg-layer-1 p-4 transition-colors hover:border-strong hover:bg-layer-1-hover">
        <Link
          href={`/${workspaceSlug}/workspace-views/${view.id}`}
          className="absolute inset-0 rounded-lg"
          aria-label={view.name}
        />
        <div className="flex items-start justify-between gap-2">
          <span className="grid size-8 place-items-center rounded-md bg-layer-2 text-secondary">
            <Filter className="size-4" />
          </span>
          {/* Above the card's link, so the menu opens instead of the view. */}
          <div className="relative z-[1]">
            <CustomMenu ellipsis>
              <CustomMenu.MenuItem onClick={() => setUpdateViewModal(true)}>
                <span className="flex items-center justify-start gap-2">
                  <EditIcon width={14} height={14} strokeWidth={2} />
                  <span>Edit view</span>
                </span>
              </CustomMenu.MenuItem>
              <CustomMenu.MenuItem onClick={() => setDeleteViewModal(true)}>
                <span className="flex items-center justify-start gap-2">
                  <TrashIcon width={14} height={14} strokeWidth={2} />
                  <span>Delete view</span>
                </span>
              </CustomMenu.MenuItem>
            </CustomMenu>
          </div>
        </div>
        <span className="flex flex-col gap-1">
          <span className="truncate text-14 font-bold text-primary">{truncateText(view.name, 60)}</span>
          <span className="line-clamp-2 text-12 leading-5 text-secondary">
            {view.description || "Saved filters, shared with the workspace."}
          </span>
        </span>
      </div>
    </>
  );
});
