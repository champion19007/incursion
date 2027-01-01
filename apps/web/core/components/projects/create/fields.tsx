/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { Controller, useFormContext } from "react-hook-form";
import { NETWORK_CHOICES } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { EmojiPicker, EmojiIconPickerTypes, Logo } from "@incursion/propel/emoji-icon-picker";
import type { TProject } from "@incursion/types";
import { CustomSelect, Input, TextArea } from "@incursion/ui";
import { cn, projectIdentifierSanitizer } from "@incursion/utils";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { ProjectNetworkIcon } from "@/components/project/project-network-icon";

const LABEL = "mb-1.5 block text-13 font-medium text-primary";

/** The icon shown beside the project's name everywhere. */
function IconField() {
  const { t } = useTranslation();
  const { control } = useFormContext<TProject>();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Controller
      name="logo_props"
      control={control}
      render={({ field: { value, onChange } }) => (
        <EmojiPicker
          iconType="material"
          isOpen={isOpen}
          handleToggle={setIsOpen}
          buttonClassName="grid size-9 place-items-center rounded-md border border-subtle bg-layer-2 hover:bg-layer-2-hover"
          label={
            <>
              <Logo logo={value} size={18} />
              <span className="sr-only">{t("change_icon")}</span>
            </>
          }
          onChange={(picked: any) => {
            onChange({
              in_use: picked.type,
              [picked.type]: picked.type === "emoji" ? { value: picked.value } : picked.value,
            });
            setIsOpen(false);
          }}
          defaultIconColor={value?.in_use === "icon" ? value.icon?.color : undefined}
          defaultOpen={value?.in_use === "emoji" ? EmojiIconPickerTypes.EMOJI : EmojiIconPickerTypes.ICON}
        />
      )}
    />
  );
}

/** What a new project needs. The ID follows the name until someone types their own. */
export function ProjectFields() {
  const { t } = useTranslation();
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<TProject>();
  const [idFollowsName, setIdFollowsName] = useState(true);

  return (
    <div className="grid gap-x-4 gap-y-5 md:grid-cols-4">
      <div className="md:col-span-3">
        <label htmlFor="name" className={LABEL}>
          {t("project_name")}
        </label>
        <div className="flex gap-2">
          <IconField />
          <Controller
            control={control}
            name="name"
            rules={{
              required: t("name_is_required"),
              maxLength: { value: 255, message: t("title_should_be_less_than_255_characters") },
            }}
            render={({ field: { value, onChange } }) => (
              <Input
                id="name"
                type="text"
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
                autoFocus
                value={value}
                onChange={(e) => {
                  onChange(e);
                  if (idFollowsName)
                    setValue("identifier", projectIdentifierSanitizer(e.target.value).substring(0, 10));
                }}
                hasError={Boolean(errors.name)}
                className="h-9 w-full"
              />
            )}
          />
        </div>
        {errors.name && <p className="mt-1 text-12 text-danger-primary">{errors.name.message}</p>}
      </div>
      <div>
        <label htmlFor="identifier" className={LABEL}>
          {t("project_id")}
        </label>
        <Controller
          control={control}
          name="identifier"
          rules={{
            required: t("project_id_is_required"),
            // Letters and numbers, Turkish capitals included.
            validate: (value) =>
              /^[ÇŞĞIİÖÜA-Z0-9]+$/.test(value.toUpperCase()) || t("only_alphanumeric_non_latin_characters_allowed"),
            maxLength: { value: 10, message: t("project_id_max_char") },
          }}
          render={({ field: { value, onChange } }) => (
            <Input
              id="identifier"
              type="text"
              value={value}
              onChange={(e) => {
                setIdFollowsName(false);
                onChange(projectIdentifierSanitizer(e.target.value));
              }}
              hasError={Boolean(errors.identifier)}
              aria-describedby="identifier-hint"
              className={cn("h-9 w-full", { uppercase: value })}
            />
          )}
        />
        {errors.identifier && <p className="mt-1 text-12 text-danger-primary">{errors.identifier.message}</p>}
      </div>
      <p id="identifier-hint" className="-mt-3 text-12 text-secondary md:col-span-4">
        {t("project_id")}: {t("project_id_tooltip_content")}
      </p>
      <div className="md:col-span-4">
        <label htmlFor="description" className={LABEL}>
          {t("description")} <span className="font-normal text-secondary">({t("common.optional").toLowerCase()})</span>
        </label>
        <Controller
          name="description"
          control={control}
          render={({ field: { value, onChange } }) => (
            <TextArea id="description" value={value} onChange={onChange} className="min-h-20 text-13" />
          )}
        />
      </div>
      <div className="md:col-span-2">
        <span className={LABEL}>{t("workspace_projects.network.label")}</span>
        <Controller
          name="network"
          control={control}
          render={({ field: { onChange, value } }) => {
            const current = NETWORK_CHOICES.find((choice) => choice.key === value);
            return (
              <CustomSelect
                value={value}
                onChange={onChange}
                label={
                  <span className="flex items-center gap-2">
                    {current && <ProjectNetworkIcon iconKey={current.iconKey} />}
                    {current ? t(current.i18n_label) : t("select_network")}
                  </span>
                }
                placement="bottom-start"
                buttonClassName="h-9 w-full rounded-md border border-subtle bg-layer-2 px-3 text-13"
              >
                {NETWORK_CHOICES.map((choice) => (
                  <CustomSelect.Option key={choice.key} value={choice.key}>
                    <span className="flex items-start gap-2">
                      <ProjectNetworkIcon iconKey={choice.iconKey} className="mt-0.5 size-3.5" />
                      <span>
                        <span className="block">{t(choice.i18n_label)}</span>
                        <span className="block text-12 text-secondary">{t(choice.description)}</span>
                      </span>
                    </span>
                  </CustomSelect.Option>
                ))}
              </CustomSelect>
            );
          }}
        />
      </div>
      <div className="md:col-span-2">
        <span className={LABEL}>
          {t("lead")} <span className="font-normal text-secondary">({t("common.optional").toLowerCase()})</span>
        </span>
        <Controller
          name="project_lead"
          control={control}
          render={({ field: { value, onChange } }) => {
            const lead = typeof value === "string" ? value : null;
            return (
              <div className="h-9">
                <MemberDropdown
                  value={lead}
                  onChange={(picked) => onChange(picked === lead ? null : picked)}
                  placeholder={t("nobody")}
                  multiple={false}
                  showUserDetails
                  buttonVariant="border-with-text"
                  buttonContainerClassName="w-full"
                  buttonClassName="rounded-md border-subtle bg-layer-2 px-3 text-13"
                  dropdownArrow
                  dropdownArrowClassName="ml-auto size-3"
                />
              </div>
            );
          }}
        />
      </div>
    </div>
  );
}
