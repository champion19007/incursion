/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Older warnings in this file; the commit hook lints whole files. Fix them when this file is next reworked.
/* oxlint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */
import { observer } from "mobx-react";
import { ListFilter } from "lucide-react";
import type { TActivityFilters, TActivityFilterOption } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { getIconButtonStyling } from "@incursion/propel/icon-button";
import { CheckIcon } from "@incursion/propel/icons";
import { PopoverMenu } from "@incursion/ui";
// helper
import { cn } from "@incursion/utils";
// constants

type TActivityFilter = {
  selectedFilters: TActivityFilters[];
  filterOptions: TActivityFilterOption[];
};

export const ActivityFilter = observer(function ActivityFilter(props: TActivityFilter) {
  const { selectedFilters = [], filterOptions } = props;

  // hooks
  const { t } = useTranslation();

  return (
    <PopoverMenu
      buttonClassName={getIconButtonStyling("tertiary", "base")}
      ariaLabel={t("common.filters")}
      button={
        <>
          <ListFilter className="size-4" />
          {selectedFilters.length < filterOptions.length && (
            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent-primary" />
          )}
        </>
      }
      panelClassName="p-2 rounded-md border border-subtle bg-surface-1"
      data={filterOptions}
      keyExtractor={(item) => item.key}
      render={(item) => (
        <div
          key={item.key}
          className="flex cursor-pointer items-center gap-2 rounded-xs p-1 px-2 text-13 transition-all hover:bg-layer-1"
          onClick={item.onClick}
        >
          <div
            className={cn(
              "flex h-3 w-3 flex-shrink-0 items-center justify-center rounded-xs bg-surface-2 transition-all",
              {
                "bg-accent-primary text-on-accent": item.isSelected,
                "bg-layer-1 text-placeholder": item.isSelected && selectedFilters.length === 1,
                "bg-surface-2": !item.isSelected,
              }
            )}
          >
            {item.isSelected && <CheckIcon className="h-2.5 w-2.5" />}
          </div>
          <div className={cn("whitespace-nowrap", item.isSelected ? "text-primary" : "text-secondary")}>
            {t(item.labelTranslationKey)}
          </div>
        </div>
      )}
    />
  );
});
