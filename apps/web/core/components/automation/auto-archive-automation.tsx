/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { PROJECT_AUTOMATION_MONTHS, EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import type { IProject } from "@incursion/types";
import { CustomSelect, ToggleSwitch } from "@incursion/ui";
// component
import { SelectMonthModal } from "@/components/automation";
import { SettingsControlItem } from "@/components/settings/control-item";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";

type Props = {
  handleChange: (formData: Partial<IProject>) => Promise<void>;
};

const initialValues: Partial<IProject> = { archive_in: 1 };

export const AutoArchiveAutomation = observer(function AutoArchiveAutomation(props: Props) {
  const { handleChange } = props;
  // router
  const { workspaceSlug } = useParams();
  // states
  const [monthModal, setmonthModal] = useState(false);
  // store hooks
  const { allowPermissions } = useUserPermissions();
  const { t } = useTranslation();

  const { currentProjectDetails } = useProject();

  const isAdmin = allowPermissions(
    [EUserPermissions.ADMIN],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug?.toString(),
    currentProjectDetails?.id
  );

  const autoArchiveStatus = useMemo(() => {
    if (currentProjectDetails?.archive_in === undefined) return false;
    return currentProjectDetails.archive_in !== 0;
  }, [currentProjectDetails]);

  const handleToggleArchive = async () => {
    if (currentProjectDetails?.archive_in === 0) {
      await handleChange({ archive_in: 1 });
    } else {
      await handleChange({ archive_in: 0 });
    }
  };

  return (
    <>
      <SelectMonthModal
        type="auto-archive"
        initialValues={initialValues}
        isOpen={monthModal}
        handleClose={() => setmonthModal(false)}
        handleChange={handleChange}
      />
      <SettingsControlItem
        title={t("project_settings.automations.auto-archive.title")}
        description={t("project_settings.automations.auto-archive.description")}
        control={
          <ToggleSwitch
            label="Auto-archive closed work items"
            value={autoArchiveStatus}
            onChange={handleToggleArchive}
            size="sm"
            disabled={!isAdmin}
          />
        }
      />
      {currentProjectDetails && autoArchiveStatus && (
        <SettingsControlItem
          className="pl-9"
          title={t("project_settings.automations.auto-archive.duration")}
          control={
            <div className="w-48">
              <CustomSelect
                value={currentProjectDetails.archive_in}
                label={`${currentProjectDetails.archive_in} ${currentProjectDetails.archive_in === 1 ? "month" : "months"}`}
                onChange={(val: number) => void handleChange({ archive_in: val })}
                input
                disabled={!isAdmin}
              >
                <>
                  {PROJECT_AUTOMATION_MONTHS.map((month) => (
                    <CustomSelect.Option key={month.value} value={month.value}>
                      {t(month.i18n_label, { months: month.value })}
                    </CustomSelect.Option>
                  ))}
                  <button
                    type="button"
                    className="flex w-full items-center rounded-sm px-1 py-1.5 text-secondary select-none hover:bg-layer-1"
                    onClick={() => setmonthModal(true)}
                  >
                    {t("common.customize_time_range")}
                  </button>
                </>
              </CustomSelect>
            </div>
          }
        />
      )}
    </>
  );
});
