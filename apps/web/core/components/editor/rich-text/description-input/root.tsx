/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useRef } from "react";
import { debounce } from "lodash-es";
import { observer } from "mobx-react";
import { Controller, useForm } from "react-hook-form";
import type { EditorRefApi, TExtensions } from "@incursion/editor";
import { useTranslation } from "@incursion/i18n";
import type { EFileAssetType, TNameDescriptionLoader } from "@incursion/types";
import { getDescriptionPlaceholderI18n } from "@incursion/utils";
// components
import { RichTextEditor } from "@/components/editor/rich-text";
// hooks
import { useEditorAsset } from "@/hooks/store/use-editor-asset";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { WorkspaceService } from "@/services/workspace.service";
// services init
const workspaceService = new WorkspaceService();

/** An empty description is stored as "" but edited as one empty line. */
const toEditorHTML = (description: string | undefined) => description?.trim() || "<p></p>";

type TFormData = {
  id: string;
  description_html: string;
  description_json?: object;
};

type Props = {
  /**
   * @description Container class name, this will be used to add custom styles to the editor container
   */
  containerClassName?: string;
  /**
   * @description Disabled, this will be used to disable the editor
   */
  disabled?: boolean;
  /**
   * @description Disabled extensions, this will be used to disable the extensions in the editor
   */
  disabledExtensions?: TExtensions[];
  /**
   * @description Editor ref, this will be used to imperatively attach editor related helper functions
   */
  editorRef?: React.RefObject<EditorRefApi>;
  /**
   * @description Entity ID, this will be used for file uploads and as the unique identifier for the entity
   */
  entityId: string;
  /**
   * @description File asset type, this will be used to upload the file to the editor
   */
  fileAssetType: EFileAssetType;
  /**
   * @description Initial value, pass the actual description to initialize the editor
   */
  initialValue: string | undefined;
  /**
   * @description Key, to ensure the editor is re-rendered when the key changes
   */
  key: string;
  /**
   * @description Submit handler, the actual function which will be called when the form is submitted
   */
  onSubmit: (value: { description_html: string; description_json: object | undefined }) => Promise<void>;
  /**
   * @description Placeholder, if not provided, the placeholder will be the default placeholder
   */
  placeholder?: string | ((isFocused: boolean, value: string) => string);
  /**
   * @description projectId, if not provided, the entity will be considered as a workspace entity
   */
  projectId?: string;
  /**
   * @description Set is submitting, use it to set the loading state of the form
   */
  setIsSubmitting: (initialValue: TNameDescriptionLoader) => void;
  /**
   * @description Workspace slug, this will be used to get the workspace details
   */
  workspaceSlug: string;
  /**
   * @description Issue sequence id, this will be used to get the issue sequence id
   */
  issueSequenceId?: number;
};

/**
 * @description DescriptionInput component for rich text editor with autosave functionality using debounce
 * The component also makes an API call to save the description on unmount
 */
export const DescriptionInput = observer(function DescriptionInput(props: Props) {
  const {
    containerClassName,
    disabled,
    disabledExtensions,
    editorRef,
    entityId,
    fileAssetType,
    initialValue,
    issueSequenceId,
    onSubmit,
    placeholder,
    projectId,
    setIsSubmitting,
    workspaceSlug,
  } = props;
  const savedDescription = toEditorHTML(initialValue);
  const ownEditorRef = useRef<EditorRefApi>(null);
  const currentEditorRef = editorRef ?? ownEditorRef;
  // ref to track if there are unsaved changes
  const hasUnsavedChanges = useRef(false);
  // the last saved text this editor knows of: its own save, or one that came in from someone else
  const lastSavedContent = useRef(savedDescription);
  // store hooks
  const { getWorkspaceBySlug } = useWorkspace();
  const { uploadEditorAsset, duplicateEditorAsset } = useEditorAsset();
  // derived values
  const workspaceDetails = getWorkspaceBySlug(workspaceSlug);
  // translation
  const { t } = useTranslation();
  // form info
  const { handleSubmit, reset, control, setValue } = useForm<TFormData>({
    defaultValues: {
      id: entityId,
      description_html: savedDescription,
    },
  });

  // submit handler
  const handleDescriptionFormSubmit = useCallback(
    async (formData: TFormData) => {
      // Set before saving: the save changes initialValue, which must not look like someone else's edit.
      lastSavedContent.current = formData.description_html;
      hasUnsavedChanges.current = false;
      await onSubmit({
        description_html: formData.description_html,
        description_json: formData.description_json,
      });
    },
    [onSubmit]
  );

  // Someone else saved this description: put their text into the open editor, around anything typed
  // here and not saved yet. The save already waiting then stores both.
  // ponytail: two saves within the same moment (or one made offline) still go to the last one; the
  // other stays in the version history. The server would have to compare versions to close that.
  useEffect(() => {
    if (savedDescription === lastSavedContent.current) return;
    const merged = currentEditorRef.current?.mergeRemoteContent(lastSavedContent.current, savedDescription);
    lastSavedContent.current = savedDescription;
    if (merged && hasUnsavedChanges.current) {
      setValue("description_html", merged.html);
      setValue("description_json", merged.json);
    } else reset({ id: entityId, description_html: savedDescription });
  }, [currentEditorRef, entityId, savedDescription, reset, setValue]);

  // ADDING handleDescriptionFormSubmit TO DEPENDENCY ARRAY PRODUCES ADVERSE EFFECTS
  // TODO: Verify the exhaustive-deps warning
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const debouncedFormSave = useCallback(
    debounce(async () => {
      handleSubmit(handleDescriptionFormSubmit)()
        .catch((error) => console.error(`Failed to save description for ${entityId}:`, error))
        .finally(() => setIsSubmitting("submitted"));
    }, 1500),
    [entityId, handleSubmit]
  );

  // Save on unmount if there are unsaved changes
  useEffect(
    () => () => {
      debouncedFormSave.cancel();

      if (hasUnsavedChanges.current) {
        handleSubmit(handleDescriptionFormSubmit)()
          .catch((error) => {
            console.error("Failed to save description on unmount:", error);
          })
          .finally(() => setIsSubmitting("submitted"));
      }
    },
    // since we don't want to save on unmount if there are no unsaved changes, no deps are needed
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  if (!workspaceDetails) return null;

  return (
    <Controller
      name="description_html"
      control={control}
      render={({ field: { onChange } }) => (
        <RichTextEditor
          key={entityId}
          editable={!disabled}
          ref={currentEditorRef}
          id={entityId}
          issueSequenceId={issueSequenceId}
          disabledExtensions={disabledExtensions}
          initialValue={savedDescription}
          value={null}
          workspaceSlug={workspaceSlug}
          workspaceId={workspaceDetails.id}
          projectId={projectId}
          dragDropEnabled
          onChange={(description_json, description_html, options) => {
            // Opening an older text gives its blocks ids. Nobody edited it, so nothing is saved.
            if (options?.isMigrationUpdate && !hasUnsavedChanges.current) {
              lastSavedContent.current = description_html;
              return;
            }
            if (description_html === lastSavedContent.current) {
              // Typed and undone again: drop the save that was waiting.
              if (hasUnsavedChanges.current) {
                debouncedFormSave.cancel();
                hasUnsavedChanges.current = false;
                setIsSubmitting("submitted");
              }
              return;
            }
            setIsSubmitting("submitting");
            onChange(description_html);
            setValue("description_json", description_json);
            hasUnsavedChanges.current = true;
            debouncedFormSave();
          }}
          placeholder={placeholder ?? ((isFocused, value) => t(getDescriptionPlaceholderI18n(isFocused, value)))}
          searchMentionCallback={async (payload) =>
            await workspaceService.searchEntity(workspaceSlug?.toString() ?? "", {
              ...payload,
              project_id: projectId,
            })
          }
          containerClassName={containerClassName}
          uploadFile={async (blockId, file) => {
            try {
              const { asset_id } = await uploadEditorAsset({
                blockId,
                data: {
                  entity_identifier: entityId,
                  entity_type: fileAssetType,
                },
                file,
                projectId,
                workspaceSlug,
              });
              return asset_id;
            } catch (error) {
              console.log("Error in uploading asset:", error);
              throw new Error("Asset upload failed. Please try again later.", { cause: error });
            }
          }}
          duplicateFile={async (assetId: string) => {
            try {
              const { asset_id } = await duplicateEditorAsset({
                assetId,
                entityType: fileAssetType,
                projectId,
                workspaceSlug,
              });
              return asset_id;
            } catch {
              throw new Error("Asset duplication failed. Please try again later.");
            }
          }}
        />
      )}
    />
  );
});
