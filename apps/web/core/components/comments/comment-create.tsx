/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef, useState } from "react";
import { observer } from "mobx-react";
import { useForm, Controller } from "react-hook-form";
import { EIssueCommentAccessSpecifier } from "@incursion/constants";
import type { EditorRefApi } from "@incursion/editor";
import type { TIssueComment, TCommentsOperations } from "@incursion/types";
import { cn, isCommentEmpty } from "@incursion/utils";
import { askedInComment, useItemAgent } from "@/components/agent/item-agent";
import { ITEM_TASK } from "@/components/agent/tasks";
import { LiteTextEditor } from "@/components/editor/lite-text";
import { useMember } from "@/hooks/store/use-member";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { FileService } from "@/services/file.service";

type TCommentCreate = {
  entityId: string;
  workspaceSlug: string;
  activityOperations: TCommentsOperations;
  showToolbarInitially?: boolean;
  projectId?: string;
  parentId?: string;
  onCancel?: () => void;
  onSubmitCallback?: (elementId: string) => void;
};

const fileService = new FileService();

export const CommentCreate = observer(function CommentCreate(props: TCommentCreate) {
  const {
    workspaceSlug,
    entityId,
    activityOperations,
    showToolbarInitially = false,
    projectId,
    parentId,
    onCancel,
    onSubmitCallback,
  } = props;
  const [uploadedAssetIds, setUploadedAssetIds] = useState<string[]>([]);
  const editorRef = useRef<EditorRefApi>(null);
  const workspaceStore = useWorkspace();
  const { getUserDetails } = useMember();
  const agent = useItemAgent(workspaceSlug, entityId);
  const workspaceId = workspaceStore.getWorkspaceBySlug(workspaceSlug)?.id as string;
  // form info
  const {
    handleSubmit,
    control,
    watch,
    formState: { isSubmitting },
    reset,
  } = useForm<Partial<TIssueComment>>({
    defaultValues: {
      comment_html: "<p></p>",
    },
  });

  const onSubmit = async (formData: Partial<TIssueComment>) => {
    const payload = parentId ? { ...formData, parent_id: parentId } : formData;
    const comment = await activityOperations.createComment(payload);
    // Not saved: what was written stays, to send again.
    if (!comment?.id) return;
    // Here and not on the server: only a person writing in the app spends their AI credit.
    const asked = askedInComment(formData.comment_html ?? "", (userId) => getUserDetails(userId)?.display_name);
    if (asked !== undefined) void agent.say({ message: asked || ITEM_TASK });
    reset({
      comment_html: "<p></p>",
    });
    editorRef.current?.clearEditor();
    onSubmitCallback?.(comment.id);
    try {
      if (uploadedAssetIds.length > 0) {
        if (projectId) {
          await fileService.updateBulkProjectAssetsUploadStatus(workspaceSlug, projectId.toString(), entityId, {
            asset_ids: uploadedAssetIds,
          });
        } else {
          await fileService.updateBulkWorkspaceAssetsUploadStatus(workspaceSlug, entityId, {
            asset_ids: uploadedAssetIds,
          });
        }
        setUploadedAssetIds([]);
      }
    } catch (error) {
      console.error(error);
    }
  };

  const commentHTML = watch("comment_html");
  const isEmpty = isCommentEmpty(commentHTML ?? undefined);

  return (
    // oxlint-disable-next-line jsx_a11y/no-static-element-interactions -- catches the editor's submit shortcut
    <div
      className={cn("sticky bottom-0 z-[4] bg-surface-1 sm:static", {
        "rounded-lg border border-subtle bg-layer-1 p-2": Boolean(parentId),
      })}
      onKeyDown={(e) => {
        if (
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !isEmpty &&
          !isSubmitting &&
          editorRef.current?.isEditorReadyToDiscard()
        )
          handleSubmit(onSubmit)(e);
      }}
    >
      <Controller
        name="access"
        control={control}
        render={({ field: { onChange: onAccessChange, value: accessValue } }) => (
          <Controller
            name="comment_html"
            control={control}
            render={({ field: { value, onChange } }) => (
              <LiteTextEditor
                editable
                withAgent={agent.isReady}
                workspaceId={workspaceId}
                id={"add_comment_" + entityId}
                value={"<p></p>"}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                onEnterKeyPress={(e) => {
                  if (!isEmpty && !isSubmitting) {
                    handleSubmit(onSubmit)(e);
                  }
                }}
                ref={editorRef}
                initialValue={value ?? "<p></p>"}
                containerClassName="min-h-min"
                onChange={(comment_json, comment_html) => onChange(comment_html)}
                accessSpecifier={accessValue ?? EIssueCommentAccessSpecifier.INTERNAL}
                handleAccessChange={onAccessChange}
                isSubmitting={isSubmitting}
                uploadFile={async (blockId, file) => {
                  const { asset_id } = await activityOperations.uploadCommentAsset(blockId, file);
                  setUploadedAssetIds((prev) => [...prev, asset_id]);
                  return asset_id;
                }}
                duplicateFile={async (assetId: string) => {
                  const { asset_id } = await activityOperations.duplicateCommentAsset(assetId);
                  setUploadedAssetIds((prev) => [...prev, asset_id]);
                  return asset_id;
                }}
                showToolbarInitially={showToolbarInitially}
                parentClassName="p-2"
                displayConfig={{
                  fontSize: "small-font",
                }}
              />
            )}
          />
        )}
      />
      {onCancel && (
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-2 py-0.5 text-11 text-tertiary hover:bg-layer-1 hover:text-primary"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
});
