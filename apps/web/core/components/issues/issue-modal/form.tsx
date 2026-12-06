// oxlint-disable promise/always-return
// oxlint-disable no-shadow
// oxlint-disable jsx_a11y/prefer-tag-over-role
/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useState, useRef, useEffect } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { FormProvider, useForm } from "react-hook-form";
// editor
import { ETabIndices, DEFAULT_WORK_ITEM_FORM_VALUES } from "@plane/constants";
import type { EditorRefApi } from "@plane/editor";
// i18n
import { FilePlus2, Loader2 } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { CloseIcon, LinkIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TIssue, TWorkspaceDraftIssue } from "@plane/types";
import { ToggleSwitch } from "@plane/ui";
import { AIService } from "@/services/ai.service";
import {
  convertWorkItemDataToSearchResponse,
  getUpdateFormDataForReset,
  cn,
  getChangedIssuefields,
  getTabIndex,
  generateWorkItemLink,
  copyTextToClipboard,
} from "@plane/utils";
import {
  IssueDefaultProperties,
  IssueDescriptionEditor,
  IssueTitleInput,
} from "@/components/issues/issue-modal/components";
import { useIssueModal } from "@/hooks/context/use-issue-modal";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useUser } from "@/hooks/store/user";
import { useWorkspaceDraftIssues } from "@/hooks/store/workspace-draft";
import { usePlatformOS } from "@/hooks/use-platform-os";
import { useProjectIssueProperties } from "@/hooks/use-project-issue-properties";
import { preferences } from "@/edge/preferences";

export interface IssueFormProps {
  data?: Partial<TIssue>;
  issueTitleRef: React.MutableRefObject<HTMLTextAreaElement | null>;
  isCreateMoreToggleEnabled: boolean;
  onAssetUpload: (assetId: string) => void;
  onCreateMoreToggleChange: (value: boolean) => void;
  onChange?: (formData: Partial<TIssue> | null) => void;
  onClose: () => void;
  onSubmit: (values: Partial<TIssue>, is_draft_issue?: boolean) => Promise<void>;
  projectId: string;
  isDraft: boolean;
  moveToIssue?: boolean;
  modalTitle?: string;
  primaryButtonText?: {
    default: string;
    loading: string;
  };
  isDuplicateModalOpen: boolean;
  handleDuplicateIssueModal: (isOpen: boolean) => void;
  handleDraftAndClose?: () => void;
  isProjectSelectionDisabled?: boolean;
  showActionButtons?: boolean;
  dataResetProperties?: any[];
}

export const IssueFormRoot = observer(function IssueFormRoot(props: IssueFormProps) {
  const { t } = useTranslation();
  const {
    data,
    issueTitleRef,
    onAssetUpload,
    onChange,
    onClose,
    onSubmit,
    projectId: defaultProjectId,
    isCreateMoreToggleEnabled,
    onCreateMoreToggleChange,
    isDraft,
    moveToIssue = false,
    modalTitle,
    primaryButtonText = {
      default: data?.id ? "Save" : isDraft ? t("save_to_drafts") : "Create work item",
      loading: `${data?.id ? t("updating") : t("saving")}`,
    },
    isProjectSelectionDisabled = false,
    showActionButtons = true,
    dataResetProperties = [],
  } = props;

  const [gptAssistantModal, setGptAssistantModal] = useState(false);
  const [isMoving, setIsMoving] = useState<boolean>(false);

  const editorRef = useRef<EditorRefApi>(null);
  const submitBtnRef = useRef<HTMLButtonElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);

  const { workspaceSlug, projectId: routeProjectId } = useParams();

  const { getProjectById } = useProject();
  const {
    workItemTemplateId,
    isApplyingTemplate,
    selectedParentIssue,
    setWorkItemTemplateId,
    setSelectedParentIssue,
    getIssueTypeIdOnProjectChange,
    getActiveAdditionalPropertiesLength,
    handlePropertyValuesValidation,
    handleCreateUpdatePropertyValues,
    handleTemplateChange,
  } = useIssueModal();
  const { isMobile } = usePlatformOS();
  const { moveIssue } = useWorkspaceDraftIssues();

  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const { fetchCycles } = useProjectIssueProperties();
  const { getStateById } = useProjectState();

  const { data: currentUser } = useUser();
  // Settings > Preferences > "Assign to me": new work items start with you as assignee. Anything
  // passed in (a board column's assignee, an item being edited) is spread after and wins.
  const formDefaults: Partial<TIssue> =
    preferences().assignSelfOnCreate && currentUser?.id
      ? { ...DEFAULT_WORK_ITEM_FORM_VALUES, assignee_ids: [currentUser.id] }
      : DEFAULT_WORK_ITEM_FORM_VALUES;

  // form info
  const methods = useForm<TIssue>({
    defaultValues: { ...formDefaults, project_id: defaultProjectId, ...data },
    reValidateMode: "onChange",
  });
  const {
    formState,
    formState: { isDirty, isSubmitting, dirtyFields },
    handleSubmit,
    reset,
    watch,
    control,
    getValues,
    setValue,
  } = methods;

  const projectId = watch("project_id");
  const activeAdditionalPropertiesLength = getActiveAdditionalPropertiesLength({
    projectId: projectId,
    workspaceSlug: workspaceSlug?.toString(),
    watch: watch,
  });

  const isDisabled = isSubmitting || isApplyingTemplate;

  const { getIndex } = getTabIndex(ETabIndices.ISSUE_FORM, isMobile);

  //reset few fields on projectId change
  useEffect(() => {
    if (isDirty) {
      if (workItemTemplateId) {
        // reset work item template id
        setWorkItemTemplateId(null);
        reset({ ...formDefaults, project_id: projectId });
        editorRef.current?.clearEditor();
      } else {
        reset(getUpdateFormDataForReset(projectId, getValues()));
      }
    }
    if (projectId && routeProjectId !== projectId) fetchCycles(workspaceSlug?.toString(), projectId);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Reset form when data prop changes
  useEffect(() => {
    if (data) {
      reset({ ...formDefaults, project_id: projectId, ...data });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dataResetProperties]);

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiDrafting, setAiDrafting] = useState(false);

  const handleAiDraft = async () => {
    const slug = workspaceSlug?.toString();
    const prompt = aiPrompt.trim();
    if (!slug || !projectId || !prompt || aiDrafting) return;
    setAiDrafting(true);
    try {
      const { draft } = await new AIService().draftWorkItem(slug, projectId, prompt);
      setValue("name", draft.name, { shouldDirty: true, shouldValidate: true });
      if (draft.description_html) {
        setValue("description_html", draft.description_html, { shouldDirty: true });
        editorRef.current?.setEditorValue(draft.description_html, false);
      }
      if (draft.priority) setValue("priority", draft.priority, { shouldDirty: true });
      if (draft.assignee_ids.length > 0) setValue("assignee_ids", draft.assignee_ids, { shouldDirty: true });
      if (draft.label_ids.length > 0) setValue("label_ids", draft.label_ids, { shouldDirty: true });
      if (draft.state_id) setValue("state_id", draft.state_id, { shouldDirty: true });
      if (draft.cycle_id) setValue("cycle_id", draft.cycle_id, { shouldDirty: true });
      if (draft.target_date) setValue("target_date", draft.target_date, { shouldDirty: true });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Work item drafted",
        message: "Review the filled fields and click Create.",
      });
    } catch (error) {
      const err = error as { detail?: string; error?: string } | undefined;
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "AI draft unavailable",
        message: err?.detail ?? err?.error ?? "Could not draft work item.",
      });
    } finally {
      setAiDrafting(false);
    }
  };

  // Update the issue type id when the project id changes
  useEffect(() => {
    const issueTypeId = watch("type_id");

    // if issue type id is present or project not available, return
    if (issueTypeId || !projectId) return;

    // get issue type id on project change
    const issueTypeIdOnProjectChange = getIssueTypeIdOnProjectChange(projectId);
    if (issueTypeIdOnProjectChange) setValue("type_id", issueTypeIdOnProjectChange, { shouldValidate: true });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, projectId]);

  useEffect(() => {
    if (workItemTemplateId && editorRef.current) {
      handleTemplateChange({
        workspaceSlug: workspaceSlug?.toString(),
        reset,
        editorRef,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workItemTemplateId]);

  const handleFormSubmit = async (formData: Partial<TIssue>, is_draft_issue = false) => {
    // Check if the editor is ready to discard
    if (!editorRef.current?.isEditorReadyToDiscard()) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: t("error"),
        message: t("editor_is_not_ready_to_discard_changes"),
      });
      return;
    }

    // check for required properties validation
    if (
      !handlePropertyValuesValidation({
        projectId: projectId,
        workspaceSlug: workspaceSlug?.toString(),
        watch: watch,
      })
    )
      return;

    const submitData = !data?.id
      ? formData
      : {
          ...getChangedIssuefields(formData, dirtyFields as { [key: string]: boolean | undefined }),
          project_id: getValues<"project_id">("project_id"),
          id: data.id,
          description_html: formData.description_html ?? "<p></p>",
          type_id: getValues<"type_id">("type_id"),
        };

    // this condition helps to move the issues from draft to project issues
    if (formData.hasOwnProperty("is_draft")) submitData.is_draft = formData.is_draft;

    await onSubmit(submitData, is_draft_issue)
      .then(() => {
        setGptAssistantModal(false);
        if (isCreateMoreToggleEnabled && workItemTemplateId) {
          handleTemplateChange({
            workspaceSlug: workspaceSlug?.toString(),
            reset,
            editorRef,
          });
        } else {
          reset({
            ...formDefaults,
            ...(isCreateMoreToggleEnabled ? { ...data } : {}),
            project_id: getValues<"project_id">("project_id"),
            type_id: getValues<"type_id">("type_id"),
            description_html: data?.description_html ?? "<p></p>",
          });
          editorRef?.current?.clearEditor();
        }
      })
      .catch((error) => {
        console.error(error);
      });
  };

  const handleMoveToProjects = async () => {
    if (!data?.id || !data?.project_id || !data) return;
    setIsMoving(true);
    try {
      await handleCreateUpdatePropertyValues({
        issueId: data.id,
        issueTypeId: data.type_id,
        projectId: data.project_id,
        workspaceSlug: workspaceSlug?.toString(),
        isDraft: true,
      });

      await moveIssue(workspaceSlug.toString(), data.id, {
        ...data,
        ...getValues(),
      } as TWorkspaceDraftIssue);
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: "Failed to move work item to project. Please try again.",
      });
    } finally {
      setIsMoving(false);
    }
  };

  const condition =
    (watch("name") && watch("name") !== "") || (watch("description_html") && watch("description_html") !== "<p></p>");

  const handleFormChange = () => {
    if (!onChange) return;

    if (isDirty && condition) onChange(watch());
    else onChange(null);
  };

  // The close (X) button: the same check the old "Discard" button made before closing.
  const handleClose = () => {
    if (editorRef.current?.isEditorReadyToDiscard()) {
      onClose();
    } else {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: "Editor is still processing changes. Please wait before proceeding.",
      });
    }
  };

  // "Discard draft": back to what the form opened with (route cycle/module, template, assign-to-me).
  // The isDirty effect below then clears the draft in the parent.
  const handleDiscardDraft = () => {
    reset();
    editorRef.current?.setEditorValue(getValues("description_html") ?? "<p></p>", false);
  };

  // header: "New work item" / "Edit MOB-12", and a link to copy when editing a saved item
  const projectIdentifier = data?.project_id ? getProjectById(data.project_id)?.identifier : undefined;
  const workItemKey = projectIdentifier && data?.sequence_id ? `${projectIdentifier}-${data.sequence_id}` : undefined;
  const title =
    modalTitle ??
    (data?.id
      ? workItemKey
        ? `Edit ${workItemKey}`
        : "Edit work item"
      : isDraft
        ? t("create_a_draft")
        : "New work item");
  const workItemLink =
    data?.id && workItemKey && !isDraft
      ? generateWorkItemLink({
          workspaceSlug: workspaceSlug?.toString(),
          projectId: data.project_id,
          issueId: data.id,
          projectIdentifier,
          sequenceId: data.sequence_id,
        })
      : undefined;

  const handleCopyLink = async () => {
    if (!workItemLink) return;
    try {
      await copyTextToClipboard(`${window.location.origin}${workItemLink}`);
      setToast({ type: TOAST_TYPE.SUCCESS, title: t("common.link_copied"), message: t("common.copied_to_clipboard") });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: t("toast.error") });
    }
  };

  // executing this useEffect when the parent_id coming from the component prop
  useEffect(() => {
    const parentId = watch("parent_id") || undefined;
    if (!parentId) return;
    if (parentId === selectedParentIssue?.id || selectedParentIssue) return;

    const issue = getIssueById(parentId);
    if (!issue) return;

    const projectDetails = getProjectById(issue.project_id);
    if (!projectDetails) return;

    const stateDetails = getStateById(issue.state_id);

    setSelectedParentIssue(
      convertWorkItemDataToSearchResponse(workspaceSlug?.toString(), issue, projectDetails, stateDetails)
    );
    // oxlint-disable-next-line eslint-plugin-react-hooks/exhaustive-deps
  }, [watch, getIssueById, getProjectById, selectedParentIssue, getStateById]);

  // executing this useEffect when isDirty changes
  useEffect(() => {
    if (!onChange) return;

    if (isDirty && condition) onChange(watch());
    else onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty]);

  useEffect(() => {
    const formElement = formRef?.current;
    const modalElement = modalContainerRef?.current;

    if (!formElement || !modalElement) return;

    const resizeObserver = new ResizeObserver(() => {
      modalElement.style.maxHeight = `${formElement?.offsetHeight}px`;
    });

    resizeObserver.observe(formElement);

    return () => {
      resizeObserver.disconnect();
    };
  }, [formRef, modalContainerRef]);

  return (
    <FormProvider {...methods}>
      <div className="flex gap-2 bg-transparent">
        <div className="w-full rounded-lg">
          <form
            ref={formRef}
            onSubmit={handleSubmit((data) => handleFormSubmit(data))}
            className="flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-lg bg-surface-1 shadow-raised-200 sm:max-h-[calc(100dvh-5rem)] md:max-h-[calc(100dvh-10rem)]"
          >
            {/* header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-subtle px-4 py-3 sm:px-5">
              <h3 className="truncate text-[20px] leading-7 font-bold text-primary">{title}</h3>
              <div className="flex shrink-0 items-center gap-1">
                {workItemLink && (
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    aria-label="Copy link"
                    title="Copy link"
                    className="grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1 hover:text-primary"
                  >
                    <LinkIcon className="size-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close"
                  title="Close"
                  className="grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1 hover:text-primary"
                >
                  <CloseIcon className="size-4" />
                </button>
              </div>
            </div>

            {/* body: title and description on the left, the field column on the right (below on phones) */}
            <div className="vertical-scrollbar flex scrollbar-sm min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:gap-5 sm:p-5 md:flex-row">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                {!data?.id && projectId && (
                  <div className="flex items-center gap-2 rounded-md border border-subtle bg-layer-1 px-2.5 py-2 transition-colors focus-within:border-accent-strong focus-within:bg-surface-1 focus-within:ring-2 focus-within:ring-accent-strong/20">
                    <FilePlus2 className="size-4 shrink-0 text-tertiary" aria-hidden="true" />
                    <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleAiDraft();
                        }
                      }}
                      placeholder="Describe it in one sentence (e.g. Urgent bug for Priya due Incursion: fix date dropdown)"
                      className="min-w-0 flex-1 border-0 bg-transparent text-13 text-primary placeholder:text-placeholder focus:outline-none focus-visible:outline-none"
                      aria-label="Draft work item from one sentence"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="base"
                      disabled={!aiPrompt.trim() || aiDrafting}
                      onClick={() => void handleAiDraft()}
                    >
                      {aiDrafting ? (
                        <span className="inline-flex items-center gap-1">
                          <Loader2 className="size-3.5 animate-spin" />
                          Drafting…
                        </span>
                      ) : (
                        "Draft"
                      )}
                    </Button>
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="name" className="text-13 font-medium text-secondary">
                    Title
                  </label>
                  <IssueTitleInput
                    control={control}
                    issueTitleRef={issueTitleRef}
                    formState={formState}
                    handleFormChange={handleFormChange}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-13 font-medium text-secondary">
                    Description <span className="font-normal text-tertiary">optional</span>
                  </span>
                  <IssueDescriptionEditor
                    control={control}
                    isDraft={isDraft}
                    issueName={watch("name")}
                    issueId={data?.id}
                    descriptionHtmlData={data?.description_html}
                    editorRef={editorRef}
                    submitBtnRef={submitBtnRef}
                    gptAssistantModal={gptAssistantModal}
                    workspaceSlug={workspaceSlug?.toString()}
                    projectId={projectId}
                    handleFormChange={handleFormChange}
                    handleDescriptionHTMLDataChange={(description_html) =>
                      setValue<"description_html">("description_html", description_html)
                    }
                    setGptAssistantModal={setGptAssistantModal}
                    handleGptAssistantClose={() => reset(getValues())}
                    onAssetUpload={onAssetUpload}
                    onClose={onClose}
                  />
                </div>
              </div>
              <IssueDefaultProperties
                control={control}
                id={data?.id}
                projectId={projectId}
                workspaceSlug={workspaceSlug?.toString()}
                selectedParentIssue={selectedParentIssue}
                startDate={watch("start_date")}
                targetDate={watch("target_date")}
                parentId={watch("parent_id")}
                isDraft={isDraft}
                isProjectSelectionDisabled={!!data?.id || !!data?.sourceIssueId || isProjectSelectionDisabled}
                handleFormChange={handleFormChange}
                setSelectedParentIssue={setSelectedParentIssue}
              />
            </div>

            {/* footer */}
            {showActionButtons && (
              <div
                className={cn(
                  "flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-subtle bg-surface-1 px-5 py-3",
                  activeAdditionalPropertiesLength > 0 && "shadow-raised-100"
                )}
              >
                <div>
                  {!data?.id && isDirty && (
                    <Button variant="ghost" size="lg" onClick={handleDiscardDraft}>
                      Discard draft
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  {!data?.id && (
                    <div className="inline-flex items-center gap-1.5">
                      <ToggleSwitch
                        id="issue-modal-create-another"
                        value={isCreateMoreToggleEnabled}
                        onChange={() => onCreateMoreToggleChange(!isCreateMoreToggleEnabled)}
                        label="Create another"
                        size="sm"
                      />
                      <label
                        htmlFor="issue-modal-create-another"
                        className="cursor-pointer text-caption-sm-regular text-secondary select-none"
                      >
                        Create another
                      </label>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <div tabIndex={isDraft ? getIndex("submit_button") : getIndex("draft_button")}>
                      <Button
                        variant={moveToIssue ? "secondary" : "primary"}
                        size="lg"
                        type="submit"
                        ref={submitBtnRef}
                        loading={isSubmitting}
                        disabled={isDisabled}
                      >
                        {isSubmitting ? primaryButtonText.loading : primaryButtonText.default}
                      </Button>
                    </div>

                    {moveToIssue && (
                      <Button
                        variant="primary"
                        type="button"
                        loading={isMoving}
                        onClick={handleMoveToProjects}
                        disabled={isMoving}
                        size="lg"
                      >
                        {t("add_to_project")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </FormProvider>
  );
});
