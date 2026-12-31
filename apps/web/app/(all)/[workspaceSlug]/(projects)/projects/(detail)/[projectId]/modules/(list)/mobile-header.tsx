/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { MODULE_VIEW_LAYOUTS } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { ChevronDownIcon } from "@incursion/propel/icons";
import { CustomMenu } from "@incursion/ui";
import { PHONE_CHIP, PhoneToolbar } from "@/components/common/phone-toolbar";
import { ModuleViewHeader } from "@/components/modules";
import { ModuleLayoutIcon } from "@/components/modules";
import { useModuleFilter } from "@/hooks/store/use-module-filter";
import { useProject } from "@/hooks/store/use-project";

export const ModulesListMobileHeader = observer(function ModulesListMobileHeader() {
  const { currentProjectDetails } = useProject();
  const { updateDisplayFilters } = useModuleFilter();
  const { t } = useTranslation();

  return (
    <PhoneToolbar>
      <CustomMenu
        maxHeight={"md"}
        className="shrink-0"
        customButton={
          <span className={PHONE_CHIP}>
            Layout <ChevronDownIcon className="size-3.5" />
          </span>
        }
        closeOnSelect
      >
        {MODULE_VIEW_LAYOUTS.map((layout) => {
          if (layout.key == "gantt") return;
          return (
            <CustomMenu.MenuItem
              key={layout.key}
              onClick={() => {
                updateDisplayFilters(currentProjectDetails!.id.toString(), { layout: layout.key });
              }}
              className="flex items-center gap-2"
            >
              <ModuleLayoutIcon layoutType={layout.key} />
              <div className="text-tertiary">{t(layout.i18n_title)}</div>
            </CustomMenu.MenuItem>
          );
        })}
      </CustomMenu>
      <ModuleViewHeader />
    </PhoneToolbar>
  );
});
