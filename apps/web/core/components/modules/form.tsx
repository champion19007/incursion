/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { ArrowRight, X } from "lucide-react";
import { ETabIndices } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import type { IModule } from "@incursion/types";
// ui
import { Input, TextArea } from "@incursion/ui";
import { getDate, renderFormattedPayloadDate, getTabIndex } from "@incursion/utils";
// components
import { FieldColumn, FieldTile, FieldTileGroup } from "@/components/common/field-tile";
import { DateDropdown } from "@/components/dropdowns/date";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { ProjectDropdown } from "@/components/dropdowns/project/dropdown";
import { ModuleStatusSelect } from "@/components/modules";
// hooks
import { useUser } from "@/hooks/store/user/user-user";

type Props = {
  handleFormSubmit: (values: Partial<IModule>, dirtyFields: any) => Promise<void>;
  handleClose: () => void;
  status: boolean;
  projectId: string;
  setActiveProject: React.Dispatch<React.SetStateAction<string | null>>;
  data?: IModule;
  isMobile?: boolean;
};

// borderless, full-width dropdown button for a field tile
const TILE_BUTTON_CLASS = "h-5 justify-start px-0 text-13 hover:bg-transparent";

const defaultValues: Partial<IModule> = {
  name: "",
  description: "",
  status: "backlog",
  lead_id: null,
  member_ids: [],
};

export function ModuleForm(props: Props) {
  const { handleFormSubmit, handleClose, status, projectId, setActiveProject, data, isMobile = false } = props;
  // store hooks
  const { projectsWithCreatePermissions } = useUser();
  // form info
  const {
    formState: { errors, isSubmitting, dirtyFields },
    handleSubmit,
    control,
    reset,
  } = useForm<IModule>({
    defaultValues: {
      project_id: projectId,
      name: data?.name || "",
      description: data?.description || "",
      status: data?.status || "backlog",
      lead_id: data?.lead_id || null,
      member_ids: data?.member_ids || [],
    },
  });

  const { getIndex } = getTabIndex(ETabIndices.PROJECT_MODULE, isMobile);

  const { t } = useTranslation();

  const handleCreateUpdateModule = async (formData: Partial<IModule>) => {
    await handleFormSubmit(formData, dirtyFields);

    reset({
      ...defaultValues,
    });
  };

  useEffect(() => {
    reset({
      ...defaultValues,
      ...data,
    });
  }, [data, reset]);

  return (
    <form className="relative" onSubmit={handleSubmit(handleCreateUpdateModule)}>
      {/* Closes like the ✕ at the top right of a create dialog; Esc works too. */}
      <button
        type="button"
        onClick={handleClose}
        aria-label="Close"
        className="absolute top-4 right-4 z-10 grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
      >
        <X className="size-4" />
      </button>
      <div className="flex flex-col gap-5 p-5 md:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex items-center gap-x-3">
            {!status && (
              <Controller
                control={control}
                name="project_id"
                render={({ field: { value, onChange } }) => (
                  <div className="h-7">
                    <ProjectDropdown
                      value={value}
                      onChange={(val) => {
                        if (!Array.isArray(val)) {
                          onChange(val);
                          setActiveProject(val);
                        }
                      }}
                      multiple={false}
                      buttonVariant="border-with-text"
                      renderCondition={(id) => !!projectsWithCreatePermissions?.[id]}
                      tabIndex={getIndex("cover_image")}
                    />
                  </div>
                )}
              />
            )}
            <h3 className="text-[20px] font-bold text-primary">
              {status ? t("common.update") : t("common.create")} {t("common.module").toLowerCase()}
            </h3>
          </div>
          <div className="space-y-1">
            <label htmlFor="name" className="text-14 font-bold text-primary">
              {t("title")}
            </label>
            <Controller
              control={control}
              name="name"
              rules={{
                required: t("title_is_required"),
                maxLength: {
                  value: 255,
                  message: t("title_should_be_less_than_255_characters"),
                },
              }}
              render={({ field: { value, onChange } }) => (
                <Input
                  id="name"
                  name="name"
                  type="text"
                  value={value}
                  onChange={onChange}
                  hasError={Boolean(errors?.name)}
                  placeholder={t("title")}
                  className="h-11 w-full text-18 font-medium"
                  tabIndex={getIndex("name")}
                  // oxlint-disable-next-line jsx_a11y/no-autofocus -- the title is the first thing to type
                  autoFocus
                />
              )}
            />
            <span className="text-11 text-danger-primary">{errors?.name?.message}</span>
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor="description" className="text-14 font-bold text-primary">
              {t("description")} <span className="font-normal text-tertiary">(optional)</span>
            </label>
            <Controller
              name="description"
              control={control}
              render={({ field: { value, onChange } }) => (
                <TextArea
                  id="description"
                  name="description"
                  value={value}
                  onChange={onChange}
                  placeholder={t("description")}
                  className="min-h-40 w-full flex-1 resize-none text-14"
                  hasError={Boolean(errors?.description)}
                  tabIndex={getIndex("description")}
                />
              )}
            />
          </div>
        </div>
        <FieldColumn className="md:pt-9">
          <p className="rounded-lg border border-accent-subtle bg-accent-subtle px-3 py-2.5 text-13 leading-5 text-primary">
            A module groups work items that together deliver one feature or goal.
          </p>
          <FieldTileGroup>
            <FieldTile label="Status">
              <ModuleStatusSelect
                control={control}
                error={errors.status}
                tabIndex={getIndex("status")}
                buttonClassName="border-0 px-0 py-0 hover:bg-transparent"
              />
            </FieldTile>
            <FieldTile label={t("lead")}>
              <Controller
                control={control}
                name="lead_id"
                render={({ field: { value, onChange } }) => (
                  <MemberDropdown
                    value={value}
                    onChange={onChange}
                    projectId={projectId}
                    multiple={false}
                    buttonVariant="transparent-with-text"
                    buttonContainerClassName="w-full"
                    buttonClassName={TILE_BUTTON_CLASS}
                    placeholder={t("lead")}
                    tabIndex={getIndex("lead")}
                  />
                )}
              />
            </FieldTile>
            <FieldTile label={t("members")}>
              <Controller
                control={control}
                name="member_ids"
                render={({ field: { value, onChange } }) => (
                  <MemberDropdown
                    value={value}
                    onChange={onChange}
                    projectId={projectId}
                    multiple
                    buttonVariant="transparent-with-text"
                    buttonContainerClassName="w-full"
                    buttonClassName={TILE_BUTTON_CLASS}
                    placeholder={t("members")}
                    tabIndex={getIndex("member_ids")}
                  />
                )}
              />
            </FieldTile>
          </FieldTileGroup>
          <Controller
            control={control}
            name="start_date"
            render={({ field: { value: startDateValue, onChange: onChangeStartDate } }) => (
              <Controller
                control={control}
                name="target_date"
                render={({ field: { value: endDateValue, onChange: onChangeEndDate } }) => (
                  // the old range picker kept start <= target; min/max dates keep that rule
                  <FieldTileGroup>
                    <FieldTile label={t("start_date")}>
                      <DateDropdown
                        value={startDateValue}
                        onChange={(val) => onChangeStartDate(val ? renderFormattedPayloadDate(val) : null)}
                        maxDate={getDate(endDateValue)}
                        buttonVariant="transparent-with-text"
                        buttonContainerClassName="w-full"
                        buttonClassName={TILE_BUTTON_CLASS}
                        placeholder={t("start_date")}
                        tabIndex={getIndex("date_range")}
                      />
                    </FieldTile>
                    <FieldTile label={t("target_date")}>
                      <DateDropdown
                        value={endDateValue}
                        onChange={(val) => onChangeEndDate(val ? renderFormattedPayloadDate(val) : null)}
                        minDate={getDate(startDateValue)}
                        buttonVariant="transparent-with-text"
                        buttonContainerClassName="w-full"
                        buttonClassName={TILE_BUTTON_CLASS}
                        placeholder={t("target_date")}
                        tabIndex={getIndex("date_range")}
                      />
                    </FieldTile>
                  </FieldTileGroup>
                )}
              />
            )}
          />
          <div className="mt-auto flex flex-col gap-1.5 pt-2">
            <Button
              variant="primary"
              size="xl"
              type="submit"
              className="w-full"
              loading={isSubmitting}
              appendIcon={<ArrowRight />}
              tabIndex={getIndex("submit")}
            >
              {status
                ? isSubmitting
                  ? t("updating")
                  : t("project_module.update_module")
                : isSubmitting
                  ? t("creating")
                  : t("project_module.create_module")}
            </Button>
          </div>
        </FieldColumn>
      </div>
    </form>
  );
}
