/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { ISection } from "@plane/types";
import { AlertModalCore } from "@plane/ui";
// hooks
import { useSection } from "@/hooks/store/use-section";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  data: ISection | null;
};

export const DeleteSectionModal = observer(function DeleteSectionModal(props: Props) {
  const { isOpen, onClose, data } = props;
  // router
  const { workspaceSlug, projectId } = useParams();
  // store hooks
  const { deleteSection } = useSection();
  // states
  const [isDeleteLoading, setIsDeleteLoading] = useState(false);

  const handleClose = () => {
    onClose();
    setIsDeleteLoading(false);
  };

  const handleDeletion = async () => {
    if (!workspaceSlug || !projectId || !data) return;

    setIsDeleteLoading(true);

    try {
      await deleteSection(workspaceSlug.toString(), projectId.toString(), data.id);
      handleClose();
    } catch (err: unknown) {
      setIsDeleteLoading(false);
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: (err as { error?: string })?.error || "Section could not be deleted. Please try again.",
      });
    }
  };

  return (
    <AlertModalCore
      handleClose={handleClose}
      handleSubmit={handleDeletion}
      isSubmitting={isDeleteLoading}
      isOpen={isOpen}
      title="Delete Section"
      content={
        <>
          Are you sure you want to delete <span className="font-medium text-primary">{data?.name}</span>? Work items in
          this section will be ungrouped, not deleted.
        </>
      }
    />
  );
});
