/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/* oxlint-disable oxc/no-map-spread -- copies on purpose */

import { observer } from "mobx-react";
import { ListFilter } from "lucide-react";
// package imports
import type { ENotificationFilterType } from "@incursion/constants";
import { FILTER_TYPE_OPTIONS } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { Tooltip } from "@incursion/propel/tooltip";
import { PopoverMenu } from "@incursion/ui";
// local imports
import { NotificationFilterOptionItem } from "./menu-option-item";
import { getIconButtonStyling } from "@incursion/propel/icon-button";

export const NotificationFilter = observer(function NotificationFilter() {
  // hooks
  const { isMobile } = usePlatformOS();
  const { t } = useTranslation();

  const translatedFilterTypeOptions = FILTER_TYPE_OPTIONS.map((filter) => ({
    ...filter,
    label: t(filter.i18n_label),
  }));

  return (
    <PopoverMenu
      data={translatedFilterTypeOptions}
      button={
        <Tooltip tooltipContent={t("notification.options.filters")} isMobile={isMobile} position="bottom">
          <span className={getIconButtonStyling("ghost", "base")}>
            <ListFilter className="size-4" />
          </span>
        </Tooltip>
      }
      ariaLabel={t("notification.options.filters")}
      keyExtractor={(item: { label: string; value: ENotificationFilterType }) => item.value}
      render={(item) => <NotificationFilterOptionItem {...item} />}
    />
  );
});
