/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { ArrowRight, X } from "lucide-react";
// plane imports
import { ETabIndices } from "@plane/constants";
// types
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import type { ICycle } from "@plane/types";
// ui
import { Input, TextArea } from "@plane/ui";
import { getDate, renderFormattedPayloadDate, getTabIndex } from "@plane/utils";
// components
import { FieldColumn } from "@/components/common/field-tile";
import { DateRangeDropdown } from "@/components/dropdowns/date-range";
import { ProjectDropdown } from "@/components/dropdowns/project/dropdown";
// hooks
import { useUser } from "@/hooks/store/user/user-user";

type Props = {
  handleFormSubmit: (values: Partial<ICycle>) => Promise<void>;
  handleClose: () => void;
  status: boolean;
  projectId: string;
  setActiveProject: (projectId: string) => void;
  data?: ICycle | null;
  isMobile?: boolean;
};

// each half of the range picker, drawn like an input
const DATE_FIELD_CLASS = "h-9 justify-start gap-2 rounded-md border-[0.5px] border-subtle-1 bg-layer-2 px-3";

const defaultValues: Partial<ICycle> = {
  name: "",
  description: "",
  start_date: null,
  end_date: null,
};

export function CycleForm(props: Props) {
  const { handleFormSubmit, handleClose, status, projectId, setActiveProject, data, isMobile = false } = props;
  // plane hooks
  const { t } = useTranslation();
  // store hooks
  const { projectsWithCreatePermissions } = useUser();
  // form data
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    control,
    reset,
  } = useForm<ICycle>({
    defaultValues: {
      project_id: projectId,
      name: data?.name || "",
      description: data?.description || "",
      start_date: data?.start_date || null,
      end_date: data?.end_date || null,
    },
  });

  const { getIndex } = getTabIndex(ETabIndices.PROJECT_CYCLE, isMobile);

  useEffect(() => {
    reset({
      ...defaultValues,
      ...data,
    });
  }, [data, reset]);

  return (
    <form className="relative" onSubmit={handleSubmit((formData) => handleFormSubmit(formData))}>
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
              {status ? t("project_cycles.update_cycle") : t("project_cycles.create_cycle")}
            </h3>
          </div>
          <div className="space-y-1">
            <label htmlFor="cycle-name" className="text-14 font-bold text-primary">
              {t("title")}
            </label>
            <Controller
              name="name"
              control={control}
              rules={{
                required: t("title_is_required"),
                maxLength: {
                  value: 255,
                  message: t("title_should_be_less_than_255_characters"),
                },
              }}
              render={({ field: { value, onChange } }) => (
                <Input
                  id="cycle-name"
                  name="name"
                  type="text"
                  placeholder={t("title")}
                  className="h-11 w-full text-18 font-medium"
                  value={value}
                  onChange={onChange}
                  hasError={Boolean(errors?.name)}
                  tabIndex={getIndex("description")}
                  // oxlint-disable-next-line jsx_a11y/no-autofocus -- the title is the first thing to type
                  autoFocus
                />
              )}
            />
            <span className="text-11 text-danger-primary">{errors?.name?.message}</span>
          </div>
          <div className="space-y-1">
            <span className="text-14 font-bold text-primary">{t("common.dates")}</span>
            <Controller
              control={control}
              name="start_date"
              render={({ field: { value: startDateValue, onChange: onChangeStartDate } }) => (
                <Controller
                  control={control}
                  name="end_date"
                  render={({ field: { value: endDateValue, onChange: onChangeEndDate } }) => (
                    // one range picker drawn as two date fields; the arrow between them reads "to"
                    <DateRangeDropdown
                      buttonVariant="transparent-with-text"
                      className="h-9 w-full"
                      buttonContainerClassName="w-full"
                      buttonClassName="gap-2 px-0 text-13 hover:bg-transparent"
                      buttonFromDateClassName={DATE_FIELD_CLASS}
                      buttonToDateClassName={DATE_FIELD_CLASS}
                      minDate={new Date()}
                      value={{
                        from: getDate(startDateValue),
                        to: getDate(endDateValue),
                      }}
                      onSelect={(val) => {
                        onChangeStartDate(val?.from ? renderFormattedPayloadDate(val.from) : null);
                        onChangeEndDate(val?.to ? renderFormattedPayloadDate(val.to) : null);
                      }}
                      placeholder={{
                        from: t("start_date"),
                        to: t("end_date"),
                      }}
                      hideIcon={{
                        from: false,
                        to: false,
                      }}
                      tabIndex={getIndex("date_range")}
                    />
                  )}
                />
              )}
            />
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor="cycle-description" className="text-14 font-bold text-primary">
              {t("description")} <span className="font-normal text-tertiary">(optional)</span>
            </label>
            <Controller
              name="description"
              control={control}
              render={({ field: { value, onChange } }) => (
                <TextArea
                  id="cycle-description"
                  name="description"
                  placeholder={t("description")}
                  className="min-h-32 w-full flex-1 resize-none text-14"
                  hasError={Boolean(errors?.description)}
                  value={value}
                  onChange={onChange}
                  tabIndex={getIndex("description")}
                />
              )}
            />
          </div>
        </div>
        <FieldColumn className="md:pt-9">
          <p className="rounded-lg border border-accent-subtle bg-accent-subtle px-3 py-2.5 text-13 leading-5 text-primary">
            A cycle is a time-boxed sprint for a set of work items.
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
                  : t("project_cycles.update_cycle")
                : isSubmitting
                  ? t("common.creating")
                  : t("project_cycles.create_cycle")}
            </Button>
          </div>
        </FieldColumn>
      </div>
    </form>
  );
}
