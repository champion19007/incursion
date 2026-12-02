/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import type { Control, FormState } from "react-hook-form";
import { Controller } from "react-hook-form";
import { ETabIndices } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { TIssue } from "@plane/types";
import { cn, getTabIndex } from "@plane/utils";
import { usePlatformOS } from "@/hooks/use-platform-os";

type TIssueTitleInputProps = {
  control: Control<TIssue>;
  issueTitleRef: React.MutableRefObject<HTMLTextAreaElement | null>;
  formState: FormState<TIssue>;
  handleFormChange: () => void;
};

export const IssueTitleInput = observer(function IssueTitleInput(props: TIssueTitleInputProps) {
  const {
    control,
    issueTitleRef,
    formState: { errors },
    handleFormChange,
  } = props;
  const { isMobile } = usePlatformOS();
  const { t } = useTranslation();

  const { getIndex } = getTabIndex(ETabIndices.ISSUE_FORM, isMobile);

  const validateWhitespace = (value: string) => {
    if (value.trim() === "") {
      return t("title_is_required");
    }
    return undefined;
  };
  return (
    <div>
      <Controller
        control={control}
        name="name"
        rules={{
          validate: validateWhitespace,
          required: t("title_is_required"),
          maxLength: {
            value: 255,
            message: t("title_should_be_less_than_255_characters"),
          },
        }}
        render={({ field: { value, onChange, ref } }) => (
          // Two lines tall, but a title is one line: newlines become spaces (as a text input did) and
          // Enter still submits the form.
          <textarea
            id="name"
            name="name"
            rows={2}
            value={value}
            onChange={(e) => {
              onChange(e.target.value.replace(/\r?\n/g, " "));
              handleFormChange();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            ref={issueTitleRef || ref}
            aria-invalid={Boolean(errors.name)}
            placeholder={t("title")}
            className={cn(
              "w-full resize-none rounded-md border-[0.5px] border-subtle-1 bg-layer-2 px-3 py-2 text-16 font-medium text-primary outline-none placeholder:text-placeholder focus:border-accent-strong focus:ring-2 focus:ring-accent-strong/20",
              errors.name && "border-danger-strong focus:border-danger-strong focus:ring-danger-strong/20"
            )}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- the title is the first thing to type
            autoFocus
            tabIndex={getIndex("name")}
          />
        )}
      />
      <span className="text-caption-sm-medium text-danger-primary">{errors?.name?.message}</span>
    </div>
  );
});
