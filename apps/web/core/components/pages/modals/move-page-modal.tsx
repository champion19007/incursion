/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { EUserPermissions } from "@plane/constants";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { getPageName } from "@plane/utils";
import type { EPageStoreType } from "@/hooks/store";
import { usePageStore } from "@/hooks/store";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import type { TPageInstance } from "@/store/pages/base-page";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  page: TPageInstance;
  storeType: EPageStoreType;
};

/** Moves a doc, with its sub-docs, to another project where the person can write docs. */
export const MovePageModal = observer(function MovePageModal(props: Props) {
  const { isOpen, onClose, page, storeType } = props;
  const [movingTo, setMovingTo] = useState<string>();
  const { workspaceSlug, projectId, pageId: routePageId } = useParams();
  const router = useAppRouter();
  const { movePage } = usePageStore(storeType);
  const { joinedProjectIds, getProjectById } = useProject();
  const { getProjectRoleByWorkspaceSlugAndProjectId } = useUserPermissions();
  const slug = workspaceSlug?.toString() ?? "";
  const targets = joinedProjectIds.filter(
    (id) =>
      id !== projectId?.toString() &&
      (getProjectRoleByWorkspaceSlugAndProjectId(slug, id) ?? 0) >= EUserPermissions.MEMBER
  );

  const move = async (newProjectId: string) => {
    if (!page.id || !projectId) return;
    setMovingTo(newProjectId);
    try {
      await movePage(slug, projectId.toString(), page.id, newProjectId);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Doc moved",
        message: `${getPageName(page.name)} is now in ${getProjectById(newProjectId)?.name ?? "the other project"}.`,
      });
      onClose();
      if (routePageId) router.push(`/${slug}/projects/${newProjectId}/pages/${page.id}/`);
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not move the doc",
        message: (error as { detail?: string } | undefined)?.detail ?? "Please try again.",
      });
    } finally {
      setMovingTo(undefined);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.LG}>
      <div className="flex flex-col gap-3 p-5">
        <h3 className="text-16 font-medium">Move “{getPageName(page.name)}”</h3>
        <p className="text-13 text-secondary">Its sub-docs move with it. Choose a project:</p>
        {targets.length === 0 ? (
          <p className="text-13 text-secondary">You have no other project where you can write docs.</p>
        ) : (
          targets.map((id) => (
            <button
              key={id}
              type="button"
              disabled={movingTo !== undefined}
              onClick={() => void move(id)}
              className="w-full rounded-sm px-4 py-3 text-left text-13 text-secondary hover:bg-surface-2 disabled:opacity-60"
            >
              {getProjectById(id)?.name}
              {movingTo === id ? " (moving…)" : ""}
            </button>
          ))
        )}
      </div>
    </ModalCore>
  );
});
