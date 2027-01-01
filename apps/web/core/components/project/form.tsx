/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */
// Older warnings in this file; the commit hook lints whole files. Fix them when this file is next reworked.
/* oxlint-disable react/incompatible-library */

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Info } from "lucide-react";
import { NETWORK_CHOICES } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { EmojiPicker, EmojiIconPickerTypes, Logo } from "@incursion/propel/emoji-icon-picker";
import { LockIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Tooltip } from "@incursion/propel/tooltip";
import type { IProject, IWorkspace } from "@incursion/types";
import { CustomSelect, Input, TextArea } from "@incursion/ui";
import { renderFormattedDate } from "@incursion/utils";
// components
import { SETTINGS_CARD } from "@/components/settings/section";
// hooks
import { useProject } from "@/hooks/store/use-project";
// services
import { ProjectService } from "@/services/project";
// local imports
import { ProjectNetworkIcon } from "./project-network-icon";

export interface IProjectDetailsForm {
  project: IProject;
  workspaceSlug: string;
  projectId: string;
  isAdmin: boolean;
}
const projectService = new ProjectService();

export function ProjectDetailsForm(props: IProjectDetailsForm) {
  const { project, workspaceSlug, projectId, isAdmin } = props;
  const { t } = useTranslation();
  // states
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // store hooks
  const { updateProject } = useProject();
  const { isMobile } = usePlatformOS();

  // form info
  const {
    handleSubmit,
    watch,
    control,
    setValue,
    setError,
    reset,
    formState: { errors, isDirty },
    getValues,
  } = useForm<IProject>({
    defaultValues: {
      ...project,
      workspace: (project.workspace as IWorkspace).id,
    },
  });
  // derived values
  const currentNetwork = NETWORK_CHOICES.find((n) => n.key === project?.network);

  useEffect(() => {
    if (project && projectId !== getValues("id")) {
      reset({
        ...project,
        workspace: (project.workspace as IWorkspace).id,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, projectId]);

  // handlers
  const handleIdentifierChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    const alphanumericValue = value.replace(/[^a-zA-Z0-9]/g, "");
    const formattedValue = alphanumericValue.toUpperCase();
    setValue("identifier", formattedValue, { shouldDirty: true });
  };

  const handleUpdateChange = async (payload: Partial<IProject>) => {
    if (!workspaceSlug || !project) return;
    return updateProject(workspaceSlug.toString(), project.id, payload)
      .then(() => {
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: t("toast.success"),
          message: t("project_settings.general.toast.success"),
        });
        return true;
      })
      .catch((error) => {
        if (error?.identifier?.includes?.("PROJECT_IDENTIFIER_ALREADY_EXIST"))
          setError("identifier", { message: t("project_identifier_already_taken") }, { shouldFocus: true });
        else setToast({ type: TOAST_TYPE.ERROR, title: t("toast.error"), message: t("something_went_wrong") });
      });
  };

  const onSubmit = async (formData: IProject) => {
    if (!workspaceSlug) return;
    setIsLoading(true);
    const payload: Partial<IProject> = {
      name: formData.name,
      network: formData.network,
      identifier: formData.identifier,
      description: formData.description,
      logo_props: formData.logo_props,
    };

    const identifierTaken =
      project.identifier !== formData.identifier &&
      (await projectService.checkProjectIdentifierAvailability(workspaceSlug, payload.identifier ?? "")).exists;
    if (identifierTaken) setError("identifier", { message: t("common.identifier_already_exists") });
    else {
      const saved = await handleUpdateChange(payload);
      // What is on screen is what is saved now, so there is nothing left to save.
      if (saved) reset(formData);
    }
    setTimeout(() => {
      setIsLoading(false);
    }, 300);
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className={SETTINGS_CARD}>
      <div className="flex w-full items-center gap-3 p-4">
        <Controller
          control={control}
          name="logo_props"
          render={({ field: { value, onChange } }) => (
            <EmojiPicker
              iconType="material"
              closeOnSelect={false}
              isOpen={isOpen}
              handleToggle={(val: boolean) => setIsOpen(val)}
              className="flex items-center justify-center"
              buttonClassName="flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center rounded-lg border border-subtle bg-layer-2 hover:bg-layer-2-hover"
              label={<Logo logo={value} size={28} />}
              // TODO: fix types
              onChange={(val: any) => {
                let logoValue = {};

                if (val?.type === "emoji")
                  logoValue = {
                    value: val.value,
                  };
                else if (val?.type === "icon") logoValue = val.value;

                onChange({
                  in_use: val?.type,
                  [val?.type]: logoValue,
                });
                setIsOpen(false);
              }}
              defaultIconColor={value?.in_use && value.in_use === "icon" ? value?.icon?.color : undefined}
              defaultOpen={
                value.in_use && value.in_use === "emoji" ? EmojiIconPickerTypes.EMOJI : EmojiIconPickerTypes.ICON
              }
              disabled={!isAdmin}
            />
          )}
        />
        <div className="flex flex-col gap-1 truncate">
          <span className="truncate text-16 font-semibold text-primary">{watch("name")}</span>
          <span className="flex items-center gap-2 text-13 text-secondary">
            <span>{watch("identifier")}</span>
            <span className="flex items-center gap-1.5">
              {project.network === 0 && <LockIcon className="h-2.5 w-2.5" />}
              {currentNetwork && t(currentNetwork?.i18n_label)}
            </span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-5 p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-13 font-medium text-primary">
            {t("common.project_name")}
          </label>
          <Controller
            control={control}
            name="name"
            rules={{
              required: t("name_is_required"),
              maxLength: {
                value: 255,
                message: "Project name should be less than 255 characters",
              },
            }}
            render={({ field: { value, onChange, ref } }) => (
              <Input
                id="name"
                name="name"
                type="text"
                ref={ref}
                value={value}
                onChange={onChange}
                hasError={Boolean(errors.name)}
                className="rounded-md"
                placeholder={t("common.project_name")}
                disabled={!isAdmin}
              />
            )}
          />
          <span className="text-11 text-danger-primary">{errors?.name?.message}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="description" className="text-13 font-medium text-primary">
            {t("description")}
          </label>
          <Controller
            name="description"
            control={control}
            render={({ field: { value, onChange } }) => (
              <TextArea
                id="description"
                name="description"
                value={value}
                placeholder={t("project_description_placeholder")}
                onChange={onChange}
                className="min-h-[102px] text-13"
                hasError={Boolean(errors?.description)}
                disabled={!isAdmin}
              />
            )}
          />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="identifier" className="text-13 font-medium text-primary">
              Project ID
            </label>
            <div className="relative">
              <Controller
                control={control}
                name="identifier"
                rules={{
                  required: t("project_id_is_required"),
                  validate: (value) => /^[ÇŞĞIİÖÜA-Z0-9]+$/.test(value.toUpperCase()) || t("project_id_allowed_char"),
                  minLength: {
                    value: 1,
                    message: t("project_id_min_char"),
                  },
                  maxLength: {
                    value: 10,
                    message: t("project_id_max_char"),
                  },
                }}
                render={({ field: { value, ref } }) => (
                  <Input
                    id="identifier"
                    name="identifier"
                    type="text"
                    value={value}
                    onChange={handleIdentifierChange}
                    ref={ref}
                    hasError={Boolean(errors.identifier)}
                    placeholder={t("project_settings.general.enter_project_id")}
                    className="w-full font-medium"
                    disabled={!isAdmin}
                  />
                )}
              />
              <Tooltip
                isMobile={isMobile}
                tooltipContent={t("project_id_tooltip_content")}
                className="text-13"
                position="right-start"
              >
                <Info className="absolute top-2.5 right-2 h-4 w-4 text-placeholder" />
              </Tooltip>
            </div>
            <span className="text-11 text-danger-primary">
              <>{errors?.identifier?.message}</>
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-13 font-medium text-primary">{t("workspace_projects.network.label")}</span>
            <Controller
              name="network"
              control={control}
              render={({ field: { value, onChange } }) => {
                const selectedNetwork = NETWORK_CHOICES.find((n) => n.key === value);
                return (
                  <CustomSelect
                    value={value}
                    onChange={onChange}
                    label={
                      <div className="flex items-center gap-1.5">
                        {selectedNetwork ? (
                          <>
                            <ProjectNetworkIcon iconKey={selectedNetwork.iconKey} className="h-3.5 w-3.5" />
                            {t(selectedNetwork.i18n_label)}
                          </>
                        ) : (
                          <span className="text-placeholder">{t("select_network")}</span>
                        )}
                      </div>
                    }
                    buttonClassName="!border-subtle !shadow-none font-medium rounded-md"
                    input
                    disabled={!isAdmin}
                    // optionsClassName="w-full"
                  >
                    {NETWORK_CHOICES.map((network) => (
                      <CustomSelect.Option key={network.key} value={network.key}>
                        <div className="flex items-start gap-2">
                          <ProjectNetworkIcon iconKey={network.iconKey} className="h-3.5 w-3.5" />
                          <div className="-mt-1">
                            <p>{t(network.i18n_label)}</p>
                            <p className="text-11 text-placeholder">{t(network.description)}</p>
                          </div>
                        </div>
                      </CustomSelect.Option>
                    ))}
                  </CustomSelect>
                );
              }}
            />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="text-12 text-tertiary">
          {t("common.created_on")} {renderFormattedDate(project?.created_at)}
        </span>
        {isAdmin && (
          <Button variant="primary" size="lg" type="submit" loading={isLoading} disabled={!isDirty}>
            {isLoading ? t("updating") : t("save_changes")}
          </Button>
        )}
      </div>
    </form>
  );
}
