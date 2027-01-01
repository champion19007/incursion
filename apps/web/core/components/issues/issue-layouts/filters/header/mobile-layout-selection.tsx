/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { ISSUE_LAYOUTS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { getButtonStyling } from "@incursion/propel/button";
import { ChevronDownIcon } from "@incursion/propel/icons";
import type { EIssueLayoutTypes } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { PHONE_CHIP } from "@/components/common/phone-toolbar";
import { IssueLayoutIcon } from "../../layout-icon";

export function MobileLayoutSelection({
  layouts,
  onChange,
  activeLayout,
  isMobile = false,
}: {
  layouts: EIssueLayoutTypes[];
  onChange: (layout: EIssueLayoutTypes) => void;
  activeLayout?: EIssueLayoutTypes;
  isMobile?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <CustomMenu
      maxHeight={"md"}
      className={isMobile ? "shrink-0" : "flex flex-grow justify-center text-13 text-secondary"}
      placement="bottom-start"
      customButton={
        isMobile ? (
          <span className={PHONE_CHIP}>
            {activeLayout && <IssueLayoutIcon layout={activeLayout} className="size-4" />}
            {t(ISSUE_LAYOUTS.find((l) => l.key === activeLayout)?.i18n_label ?? "common.layout")}
            <ChevronDownIcon className="size-3.5" />
          </span>
        ) : (
          <span className={cn(getButtonStyling("secondary", "base"), "relative px-2")}>
            {activeLayout && (
              <IssueLayoutIcon layout={activeLayout} size={14} strokeWidth={2} className={`h-3.5 w-3.5`} />
            )}
            <ChevronDownIcon className="my-auto size-3 text-secondary" strokeWidth={2} />
          </span>
        )
      }
      customButtonClassName={isMobile ? "" : "flex flex-grow justify-center text-secondary text-13"}
      closeOnSelect
    >
      {ISSUE_LAYOUTS.filter((l) => layouts.includes(l.key)).map((layout) => (
        <CustomMenu.MenuItem
          key={layout.key}
          onClick={() => {
            // Choosing a layout empties the list, and only a newly opened layout loads it again.
            if (layout.key !== activeLayout) onChange(layout.key);
          }}
          className="flex items-center gap-2"
        >
          <IssueLayoutIcon layout={layout.key} className="h-3 w-3" />
          <div className="text-tertiary">{t(layout.i18n_label)}</div>
        </CustomMenu.MenuItem>
      ))}
    </CustomMenu>
  );
}
