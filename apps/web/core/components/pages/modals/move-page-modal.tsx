/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { mutate } from "swr";
import { EUserPermissions } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";
import { getPageName } from "@incursion/utils";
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

/** Moves a doc, with its sub-docs, to another collection or Standalone (no collection). */
export const MovePageModal = observer(function MovePageModal(props: Props) {
  const { isOpen, onClose, page, storeType } = props;
  const [movingTo, setMovingTo] = useState<string | null>();
  const { workspaceSlug, projectId, pageId: routePageId } = useParams();
  const router = useAppRouter();
  const { movePage } = usePageStore(storeType);
  const { joinedProjectIds, getProjectById } = useProject();
  const { getProjectRoleByWorkspaceSlugAndProjectId } = useUserPermissions();
  const slug = workspaceSlug?.toString() ?? "";
  const currentProjectId = projectId?.toString() ?? page.project_ids?.[0] ?? "";
  const targets = joinedProjectIds.filter(
    (id) =>
      id !== currentProjectId && (getProjectRoleByWorkspaceSlugAndProjectId(slug, id) ?? 0) >= EUserPermissions.MEMBER
  );

  const move = async (newProjectId: string | null) => {
    if (!page.id) return;
    setMovingTo(newProjectId);
    try {
      await movePage(slug, currentProjectId, page.id, newProjectId);
      void mutate(["workspace-docs", slug]);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Doc moved",
        message: `${getPageName(page.name)} is now in ${newProjectId ? (getProjectById(newProjectId)?.name ?? "the other collection") : "Standalone (no collection)"}.`,
      });
      onClose();
      if (routePageId) {
        router.push(
          newProjectId ? `/${slug}/projects/${newProjectId}/pages/${page.id}/` : `/${slug}/docs/pages/${page.id}/`
        );
      }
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
        <p className="text-13 text-secondary">Its sub-docs move with it. Choose a collection or None (Standalone):</p>
        {currentProjectId && (
          <button
            type="button"
            disabled={movingTo !== undefined}
            onClick={() => void move(null)}
            className="w-full rounded-sm px-4 py-3 text-left text-13 text-secondary hover:bg-surface-2 disabled:opacity-60"
          >
            None (Standalone)
            {movingTo === null ? " (moving…)" : ""}
          </button>
        )}
        {targets.length === 0 && !currentProjectId ? (
          <p className="text-13 text-secondary">You have no collection where you can write docs.</p>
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
