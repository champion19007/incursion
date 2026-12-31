/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";
import { getPageName } from "@incursion/utils";
import { useMember } from "@/hooks/store/use-member";
import { ProjectPageService } from "@/services/page/project-page.service";
import type { TPageInstance } from "@/store/pages/base-page";

type TAccess = "none" | "view" | "edit";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  page: TPageInstance;
};

const pageService = new ProjectPageService();

/** The owner of a private doc chooses which project members may view or edit it. */
export const SharePageModal = observer(function SharePageModal(props: Props) {
  const { isOpen, onClose, page } = props;
  const { workspaceSlug, projectId } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const project = projectId?.toString() ?? page.project_ids?.[0] ?? "";
  const {
    project: { getProjectMemberIds, getProjectMemberDetails },
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const [access, setAccess] = useState<Record<string, TAccess>>({});
  const [saving, setSaving] = useState(false);
  const memberPool = project ? (getProjectMemberIds(project, true) ?? []) : (workspaceMemberIds ?? []);
  const members = memberPool.filter((userId) => userId !== page.owned_by);

  useEffect(() => {
    if (!isOpen || !page.id) return;
    pageService
      .fetchShares(slug, project, page.id)
      .then((shares) => setAccess(Object.fromEntries(shares.map((share) => [share.user_id, share.access]))))
      .catch(() => setAccess({}));
  }, [isOpen, slug, project, page.id]);

  const save = async () => {
    if (!page.id) return;
    setSaving(true);
    try {
      const shares = Object.entries(access)
        .filter((entry): entry is [string, "view" | "edit"] => entry[1] !== "none")
        .map(([user_id, level]) => ({ user_id, access: level }));
      await pageService.updateShares(slug, project, page.id, shares);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Sharing saved",
        message: `${getPageName(page.name)} sharing updated.`,
      });
      onClose();
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not save sharing",
        message: (error as { detail?: string; shared_with?: string[] } | undefined)?.detail ?? "Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.XL}>
      <div className="flex flex-col gap-3 p-5">
        <h3 className="text-16 font-medium">Share “{getPageName(page.name)}”</h3>
        <p className="text-13 text-secondary">
          This doc is private. Choose who else in the {project ? "project" : "workspace"} may read or edit it.
        </p>
        {members.length === 0 ? (
          <p className="text-13 text-secondary">No one else is in this {project ? "project" : "workspace"} yet.</p>
        ) : (
          <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {members.map((userId) => {
              const name =
                (project
                  ? getProjectMemberDetails(userId, project)?.member.display_name
                  : getWorkspaceMemberDetails(userId)?.member.display_name) ?? userId;
              return (
                <label key={userId} className="flex items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-13">
                  <span className="truncate">{name}</span>
                  <select
                    aria-label={`Access for ${name}`}
                    value={access[userId] ?? "none"}
                    onChange={(e) => setAccess({ ...access, [userId]: e.target.value as TAccess })}
                    className="rounded-sm border border-subtle bg-surface-1 px-2 py-1 text-13"
                  >
                    <option value="none">No access</option>
                    <option value="view">Can view</option>
                    <option value="edit">Can edit</option>
                  </select>
                </label>
              );
            })}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={saving}>
            Save
          </Button>
        </div>
      </div>
    </ModalCore>
  );
});
