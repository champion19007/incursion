/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { forwardRef, useEffect } from "react";
import { observer } from "mobx-react";
import type { SubmitHandler } from "react-hook-form";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { ISection } from "@incursion/types";
import { Input } from "@incursion/ui";

export type TSectionOperationsCallbacks = {
  createSection: (data: Partial<ISection>) => Promise<ISection>;
  updateSection: (sectionId: string, data: Partial<ISection>) => Promise<ISection>;
};

type TCreateUpdateSectionInlineProps = {
  sectionForm: boolean;
  setSectionForm: React.Dispatch<React.SetStateAction<boolean>>;
  isUpdating: boolean;
  sectionOperationsCallbacks: TSectionOperationsCallbacks;
  sectionToUpdate?: ISection;
  onClose?: () => void;
};

const defaultValues: Partial<ISection> = {
  name: "",
};

export const CreateUpdateSectionInline = observer(
  forwardRef(function CreateUpdateSectionInline(
    props: TCreateUpdateSectionInlineProps,
    ref: React.ForwardedRef<HTMLDivElement>
  ) {
    const { sectionForm, setSectionForm, isUpdating, sectionOperationsCallbacks, sectionToUpdate, onClose } = props;
    // form info
    const {
      handleSubmit,
      control,
      reset,
      formState: { errors, isSubmitting },
      setFocus,
      setValue,
    } = useForm<ISection>({ defaultValues });

    const { t } = useTranslation();

    const handleClose = () => {
      setSectionForm(false);
      reset(defaultValues);
      if (onClose) onClose();
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const getErrorMessage = (error: any): string => error?.detail ?? error?.error ?? t("common.something_went_wrong");

    const handleSectionCreate: SubmitHandler<ISection> = async (formData) => {
      if (isSubmitting) return;

      try {
        await sectionOperationsCallbacks.createSection(formData);
        reset(defaultValues);
        handleClose();
      } catch (error) {
        setToast({ title: "Error!", type: TOAST_TYPE.ERROR, message: getErrorMessage(error) });
        reset(formData);
      }
    };

    const handleSectionUpdate: SubmitHandler<ISection> = async (formData) => {
      if (!sectionToUpdate?.id || isSubmitting) return;

      try {
        await sectionOperationsCallbacks.updateSection(sectionToUpdate.id, formData);
        reset(defaultValues);
        handleClose();
      } catch (error) {
        setToast({ title: "Oops!", type: TOAST_TYPE.ERROR, message: getErrorMessage(error) });
        reset(formData);
      }
    };

    const handleFormSubmit = (formData: ISection) => {
      if (isUpdating) handleSectionUpdate(formData);
      else handleSectionCreate(formData);
    };

    useEffect(() => {
      setFocus("name");
    }, [setFocus, sectionForm]);

    useEffect(() => {
      if (!sectionToUpdate) return;
      setValue("name", sectionToUpdate.name);
    }, [sectionToUpdate, setValue]);

    return (
      <>
        <div
          ref={ref}
          className={`flex w-full scroll-m-8 items-center gap-2 bg-surface-1 ${sectionForm ? "" : "hidden"}`}
        >
          <div className="flex flex-1 flex-col justify-center">
            <Controller
              control={control}
              name="name"
              rules={{
                required: "Section name is required",
                maxLength: {
                  value: 255,
                  message: "Section name should be less than 255 characters",
                },
              }}
              render={({ field: { value, onChange, ref: fieldRef } }) => (
                <Input
                  id="sectionName"
                  name="name"
                  type="text"
                  value={value}
                  onChange={onChange}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    void handleSubmit(handleFormSubmit)();
                  }}
                  ref={fieldRef}
                  hasError={Boolean(errors.name)}
                  placeholder="Section name"
                  className="w-full"
                />
              )}
            />
          </div>
          <Button variant="secondary" onClick={() => handleClose()}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={(e) => {
              e.preventDefault();
              handleSubmit(handleFormSubmit)();
            }}
            loading={isSubmitting}
          >
            {isUpdating ? (isSubmitting ? t("updating") : t("update")) : isSubmitting ? t("adding") : t("add")}
          </Button>
        </div>
        {errors.name?.message && <p className="p-0.5 pl-1 text-13 text-danger-primary">{errors.name?.message}</p>}
      </>
    );
  })
);
