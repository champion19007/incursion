/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { FormEvent } from "react";
import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { ETabIndices, EPageAccess } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { EmojiPicker, EmojiIconPickerTypes, Logo } from "@incursion/propel/emoji-icon-picker";
import { GlobeIcon, LockIcon, PageIcon } from "@incursion/propel/icons";
import type { ISvgIcons } from "@incursion/propel/icons";
import type { TPage } from "@incursion/types";
import { Input } from "@incursion/ui";
import { getTabIndex } from "@incursion/utils";
// components
import { AccessField } from "@/components/common/access-field";
import { FieldColumn, FieldTile, FieldTileGroup } from "@/components/common/field-tile";

type Props = {
  formData: Partial<TPage>;
  handleFormData: <T extends keyof TPage>(key: T, value: TPage[T]) => void;
  handleModalClose: () => void;
  handleFormSubmit: () => Promise<void>;
};

const PAGE_ACCESS_SPECIFIERS: {
  key: EPageAccess;
  i18n_label: string;
  icon: LucideIcon | React.FC<ISvgIcons>;
}[] = [
  { key: EPageAccess.PUBLIC, i18n_label: "common.access.public", icon: GlobeIcon },
  { key: EPageAccess.PRIVATE, i18n_label: "common.access.private", icon: LockIcon },
];

export function PageForm(props: Props) {
  const { formData, handleFormData, handleModalClose, handleFormSubmit } = props;
  // hooks
  const { isMobile } = usePlatformOS();
  const { t } = useTranslation();
  // state
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const i18n_access_label = PAGE_ACCESS_SPECIFIERS.find((access) => access.key === formData.access)?.i18n_label;

  const { getIndex } = getTabIndex(ETabIndices.PROJECT_PAGE, isMobile);

  const handlePageFormSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try {
      setIsSubmitting(true);
      await handleFormSubmit();
      setIsSubmitting(false);
    } catch {
      setIsSubmitting(false);
    }
  };

  const isTitleLengthMoreThan255Character = formData.name ? formData.name.length > 255 : false;

  return (
    <form className="relative" onSubmit={handlePageFormSubmit}>
      {/* Closes like the ✕ at the top right of a create dialog; Esc works too. */}
      <button
        type="button"
        onClick={handleModalClose}
        aria-label="Close"
        className="absolute top-4 right-4 z-10 grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
      >
        <X className="size-4" />
      </button>
      <div className="flex flex-col gap-5 p-5 md:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h3 className="text-[20px] font-bold text-primary">Create page</h3>
          <div className="space-y-1">
            <label htmlFor="name" className="text-14 font-bold text-primary">
              {t("title")}
            </label>
            <div className="flex w-full items-start gap-2">
              <EmojiPicker
                isOpen={isOpen}
                handleToggle={(val: boolean) => setIsOpen(val)}
                className="flex-shrink0 flex items-center justify-center"
                buttonClassName="flex items-center justify-center bg-layer-2 hover:bg-layer-2-hover rounded-md"
                label={
                  <span className="grid size-11 place-items-center rounded-md">
                    <>
                      {formData?.logo_props?.in_use ? (
                        <Logo logo={formData?.logo_props} size={18} type="lucide" />
                      ) : (
                        <PageIcon className="h-4 w-4 text-tertiary" />
                      )}
                    </>
                  </span>
                }
                onChange={(val: any) => {
                  let logoValue = {};

                  if (val?.type === "emoji")
                    logoValue = {
                      value: val.value,
                      url: undefined,
                    };
                  else if (val?.type === "icon") logoValue = val.value;

                  handleFormData("logo_props", {
                    in_use: val?.type,
                    [val?.type]: logoValue,
                  });
                  setIsOpen(false);
                }}
                defaultIconColor={
                  formData?.logo_props?.in_use && formData?.logo_props?.in_use === "icon"
                    ? formData?.logo_props?.icon?.color
                    : undefined
                }
                defaultOpen={
                  formData?.logo_props?.in_use && formData?.logo_props?.in_use === "emoji"
                    ? EmojiIconPickerTypes.EMOJI
                    : EmojiIconPickerTypes.ICON
                }
              />
              <div className="flew-grow w-full space-y-1">
                <Input
                  id="name"
                  type="text"
                  value={formData.name}
                  onChange={(e) => handleFormData("name", e.target.value)}
                  placeholder="Title"
                  className="h-11 w-full resize-none text-18 font-medium"
                  tabIndex={getIndex("name")}
                  required
                  // oxlint-disable-next-line jsx_a11y/no-autofocus -- the title is the first thing to type
                  autoFocus
                />
                {isTitleLengthMoreThan255Character && (
                  <span className="text-11 text-danger-primary">
                    Max length of the name should be less than 255 characters
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
        <FieldColumn className="md:pt-9">
          <p className="rounded-lg border border-accent-subtle bg-accent-subtle px-3 py-2.5 text-13 leading-5 text-primary">
            A page is a shared document for notes, specs and decisions in this project.
          </p>
          <FieldTileGroup>
            <FieldTile label="Access">
              <div className="flex items-center gap-2">
                <AccessField
                  onChange={(access) => handleFormData("access", access)}
                  value={formData?.access ?? EPageAccess.PUBLIC}
                  accessSpecifiers={PAGE_ACCESS_SPECIFIERS}
                  isMobile={isMobile}
                />
                <span>{t(i18n_access_label || "")}</span>
              </div>
            </FieldTile>
          </FieldTileGroup>
          <div className="mt-auto flex flex-col gap-1.5 pt-2">
            <Button
              variant="primary"
              size="xl"
              type="submit"
              className="w-full"
              loading={isSubmitting}
              disabled={isTitleLengthMoreThan255Character}
              appendIcon={<ArrowRight />}
              tabIndex={getIndex("submit")}
            >
              {isSubmitting ? "Creating" : "Create page"}
            </Button>
          </div>
        </FieldColumn>
      </div>
    </form>
  );
}
