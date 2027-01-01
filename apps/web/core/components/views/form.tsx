/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { Controller, useForm } from "react-hook-form";
import { ArrowRight, X } from "lucide-react";
import { ETabIndices, ISSUE_DISPLAY_FILTERS_BY_PAGE } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { EmojiPicker, EmojiIconPickerTypes, Logo } from "@incursion/propel/emoji-icon-picker";
import { ViewsIcon } from "@incursion/propel/icons";
import type {
  IIssueDisplayFilterOptions,
  IIssueDisplayProperties,
  IProjectView,
  EIssueLayoutTypes,
  IIssueFilters,
} from "@incursion/types";
import { EViewAccess, EIssuesStoreType } from "@incursion/types";
import { Input, TextArea } from "@incursion/ui";
import { getComputedDisplayFilters, getComputedDisplayProperties, getTabIndex } from "@incursion/utils";
// components
import { FieldColumn } from "@/components/common/field-tile";
import { DisplayFiltersSelection, FiltersDropdown } from "@/components/issues/issue-layouts/filters";
import { WorkItemFiltersRow } from "@/components/work-item-filters/filters-row";
// hooks
import { useProject } from "@/hooks/store/use-project";
// local imports
import { LayoutDropDown } from "../dropdowns/layout";
import { ProjectLevelWorkItemFiltersHOC } from "../work-item-filters/filters-hoc/project-level";

type Props = {
  data?: IProjectView | null;
  handleClose: () => void;
  handleFormSubmit: (values: IProjectView) => Promise<void>;
  preLoadedData?: Partial<IProjectView> | null;
  projectId: string;
  workspaceSlug: string;
};

const DEFAULT_VALUES: Partial<IProjectView> = {
  name: "",
  description: "",
  access: EViewAccess.PUBLIC,
  display_properties: getComputedDisplayProperties(),
  display_filters: { ...getComputedDisplayFilters(), group_by: "state" },
};

export const ProjectViewForm = observer(function ProjectViewForm(props: Props) {
  const { handleFormSubmit, handleClose, data, preLoadedData, projectId, workspaceSlug } = props;
  // i18n
  const { t } = useTranslation();
  // state
  const [isOpen, setIsOpen] = useState(false);
  // store hooks
  const { getProjectById } = useProject();
  const { isMobile } = usePlatformOS();
  // form info
  const defaultValues = {
    ...DEFAULT_VALUES,
    ...preLoadedData,
    ...data,
  };
  const {
    control,
    formState: { errors, isSubmitting },
    getValues,
    handleSubmit,
    reset,
    setValue,
    watch,
  } = useForm<IProjectView>({
    defaultValues,
  });
  // derived values
  const projectDetails = getProjectById(projectId);
  const logoValue = watch("logo_props");
  const workItemFilters: IIssueFilters = {
    richFilters: getValues("rich_filters"),
    displayFilters: getValues("display_filters"),
    displayProperties: getValues("display_properties"),
    kanbanFilters: undefined,
  };
  const { getIndex } = getTabIndex(ETabIndices.PROJECT_VIEW, isMobile);

  const handleCreateUpdateView = async (formData: IProjectView) => {
    await handleFormSubmit({
      name: formData.name,
      description: formData.description,
      logo_props: formData.logo_props,
      rich_filters: formData.rich_filters,
      display_filters: formData.display_filters,
      display_properties: formData.display_properties,
      access: formData.access,
    } as IProjectView);

    reset({
      ...defaultValues,
    });
  };

  return (
    <form className="relative" onSubmit={handleSubmit(handleCreateUpdateView)}>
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
          <h3 className="text-[20px] font-bold text-primary">
            {data ? t("view.update.label") : t("view.create.label")}
          </h3>
          <div className="space-y-1">
            <label htmlFor="name" className="text-14 font-bold text-primary">
              {t("common.title")}
            </label>
            <div className="flex w-full items-start gap-2">
              <EmojiPicker
                iconType="lucide"
                isOpen={isOpen}
                handleToggle={(val: boolean) => setIsOpen(val)}
                className="flex-shrink0 flex items-center justify-center"
                buttonClassName="flex items-center justify-center"
                label={
                  <span className="grid size-11 place-items-center rounded-md bg-surface-2">
                    <>
                      {logoValue?.in_use ? (
                        <Logo logo={logoValue} size={18} type="lucide" />
                      ) : (
                        <ViewsIcon className="h-4 w-4 text-tertiary" />
                      )}
                    </>
                  </span>
                }
                // TODO: fix types
                onChange={(val: any) => {
                  // oxlint-disable-next-line no-shadow
                  let logoValue = {};

                  if (val?.type === "emoji")
                    logoValue = {
                      value: val.value,
                    };
                  else if (val?.type === "icon") logoValue = val.value;

                  setValue("logo_props", {
                    in_use: val?.type,
                    [val?.type]: logoValue,
                  });
                  setIsOpen(false);
                }}
                defaultIconColor={
                  logoValue?.in_use && logoValue?.in_use === "icon" ? logoValue?.icon?.color : undefined
                }
                defaultOpen={
                  logoValue?.in_use && logoValue?.in_use === "emoji"
                    ? EmojiIconPickerTypes.EMOJI
                    : EmojiIconPickerTypes.ICON
                }
              />
              <div className="flew-grow w-full space-y-1">
                <Controller
                  control={control}
                  name="name"
                  rules={{
                    required: t("form.title.required"),
                    maxLength: {
                      value: 255,
                      message: t("form.title.max_length", { length: 255 }),
                    },
                  }}
                  render={({ field: { value, onChange } }) => (
                    <Input
                      id="name"
                      type="name"
                      name="name"
                      value={value}
                      onChange={onChange}
                      hasError={Boolean(errors.name)}
                      placeholder={t("common.title")}
                      className="h-11 w-full text-18 font-medium"
                      tabIndex={getIndex("name")}
                      // oxlint-disable-next-line jsx_a11y/no-autofocus
                      autoFocus
                    />
                  )}
                />
                <span className="text-11 text-danger-primary">{errors?.name?.message?.toString()}</span>
              </div>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="description" className="text-14 font-bold text-primary">
              {t("common.description")} <span className="font-normal text-tertiary">(optional)</span>
            </label>
            <Controller
              name="description"
              control={control}
              render={({ field: { value, onChange } }) => (
                <TextArea
                  id="description"
                  name="description"
                  placeholder={t("common.description")}
                  className="min-h-24 w-full resize-none text-14"
                  hasError={Boolean(errors?.description)}
                  value={value}
                  onChange={onChange}
                  tabIndex={getIndex("descriptions")}
                />
              )}
            />
          </div>
          {/* the filter row is too wide for the side column, so it stays here under the title */}
          <div className="space-y-2">
            <span className="text-14 font-bold text-primary">{t("common.filters")}</span>
            <div className="flex gap-2">
              <Controller
                control={control}
                name="display_filters"
                render={({ field: { onChange: onDisplayFiltersChange, value: displayFilters } }) => (
                  <>
                    {/* layout dropdown */}
                    <LayoutDropDown
                      onChange={(selectedValue: EIssueLayoutTypes) =>
                        onDisplayFiltersChange({
                          ...displayFilters,
                          layout: selectedValue,
                        })
                      }
                      value={displayFilters.layout}
                    />
                    {/* display filters dropdown */}
                    <Controller
                      control={control}
                      name="display_properties"
                      render={({ field: { onChange: onDisplayPropertiesChange, value: displayProperties } }) => (
                        <FiltersDropdown title={t("common.display")}>
                          <DisplayFiltersSelection
                            layoutDisplayFiltersOptions={
                              ISSUE_DISPLAY_FILTERS_BY_PAGE.issues.layoutOptions[displayFilters.layout]
                            }
                            displayFilters={displayFilters ?? {}}
                            handleDisplayFiltersUpdate={(updatedDisplayFilter: Partial<IIssueDisplayFilterOptions>) => {
                              onDisplayFiltersChange({
                                ...displayFilters,
                                ...updatedDisplayFilter,
                              });
                            }}
                            displayProperties={displayProperties ?? {}}
                            handleDisplayPropertiesUpdate={(
                              updatedDisplayProperties: Partial<IIssueDisplayProperties>
                            ) => {
                              onDisplayPropertiesChange({
                                ...displayProperties,
                                ...updatedDisplayProperties,
                              });
                            }}
                            cycleViewDisabled={!projectDetails?.cycle_view}
                            moduleViewDisabled={!projectDetails?.module_view}
                          />
                        </FiltersDropdown>
                      )}
                    />
                  </>
                )}
              />
            </div>
            {/* filters dropdown */}
            <Controller
              control={control}
              name="rich_filters"
              render={({ field: { onChange: onFiltersChange } }) => (
                <ProjectLevelWorkItemFiltersHOC
                  entityId={data?.id}
                  entityType={EIssuesStoreType.PROJECT_VIEW}
                  filtersToShowByLayout={ISSUE_DISPLAY_FILTERS_BY_PAGE.issues.filters}
                  initialWorkItemFilters={workItemFilters}
                  isTemporary
                  updateFilters={(updateFilters) => onFiltersChange(updateFilters)}
                  projectId={projectId}
                  showOnMount
                  workspaceSlug={workspaceSlug}
                >
                  {({ filter: projectViewWorkItemsFilter }) =>
                    projectViewWorkItemsFilter && (
                      <WorkItemFiltersRow filter={projectViewWorkItemsFilter} variant="modal" />
                    )
                  }
                </ProjectLevelWorkItemFiltersHOC>
              )}
            />
          </div>
        </div>
        <FieldColumn className="md:pt-9">
          <p className="rounded-lg border border-accent-subtle bg-accent-subtle px-3 py-2.5 text-13 leading-5 text-primary">
            A view saves a set of filters and display options, so the same list of work items is one click away.
          </p>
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
              {data
                ? isSubmitting
                  ? t("common.updating")
                  : t("view.update.label")
                : isSubmitting
                  ? t("common.creating")
                  : t("view.create.label")}
            </Button>
          </div>
        </FieldColumn>
      </div>
    </form>
  );
});
