/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { PROJECT_AUTOMATION_MONTHS, EUserPermissions, EUserPermissionsLevel, EIconSize } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { StateGroupIcon, StatePropertyIcon } from "@incursion/propel/icons";
import type { IProject } from "@incursion/types";
import { CustomSelect, CustomSearchSelect, ToggleSwitch } from "@incursion/ui";
import { SelectMonthModal } from "@/components/automation";
import { SettingsControlItem } from "@/components/settings/control-item";
// hooks
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useUserPermissions } from "@/hooks/store/user";

type Props = {
  handleChange: (formData: Partial<IProject>) => Promise<void>;
};

export const AutoCloseAutomation = observer(function AutoCloseAutomation(props: Props) {
  const { handleChange } = props;
  // router
  const { workspaceSlug } = useParams();
  // states
  const [monthModal, setmonthModal] = useState(false);
  // store hooks
  const { currentProjectDetails } = useProject();
  const { projectStates } = useProjectState();
  const { allowPermissions } = useUserPermissions();
  const { t } = useTranslation();

  // const stateGroups = projectStateStore.groupedProjectStates ?? undefined;

  const options = projectStates
    ?.filter((state) => state.group === "cancelled")
    .map((state) => ({
      value: state.id,
      query: state.name,
      content: (
        <div className="flex items-center gap-2">
          <StateGroupIcon stateGroup={state.group} color={state.color} size={EIconSize.LG} />
          {state.name}
        </div>
      ),
    }));

  const multipleOptions = (options ?? []).length > 1;

  const defaultState = projectStates?.find((s) => s.group === "cancelled")?.id || null;

  const selectedOption = projectStates?.find((s) => s.id === (currentProjectDetails?.close_state ?? defaultState));
  const currentDefaultState = projectStates?.find((s) => s.id === defaultState);

  const initialValues: Partial<IProject> = {
    close_in: 1,
    close_state: defaultState,
  };

  const isAdmin = allowPermissions(
    [EUserPermissions.ADMIN],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug?.toString(),
    currentProjectDetails?.id
  );

  const autoCloseStatus = useMemo(() => {
    if (currentProjectDetails?.close_in === undefined) return false;
    return currentProjectDetails.close_in !== 0;
  }, [currentProjectDetails]);

  return (
    <>
      <SelectMonthModal
        type="auto-close"
        initialValues={initialValues}
        isOpen={monthModal}
        handleClose={() => setmonthModal(false)}
        handleChange={handleChange}
      />
      <SettingsControlItem
        title={t("project_settings.automations.auto-close.title")}
        description={t("project_settings.automations.auto-close.description")}
        control={
          <ToggleSwitch
            label="Auto-close work items"
            value={autoCloseStatus}
            onChange={() => {
              if (currentProjectDetails?.close_in === 0) {
                void handleChange({ close_in: 1, close_state: defaultState });
              } else {
                void handleChange({ close_in: 0, close_state: null });
              }
            }}
            size="sm"
            disabled={!isAdmin}
          />
        }
      />
      {currentProjectDetails && autoCloseStatus && (
        <>
          <SettingsControlItem
            className="pl-9"
            title={t("project_settings.automations.auto-close.duration")}
            control={
              <div className="w-48">
                <CustomSelect
                  value={currentProjectDetails.close_in}
                  label={`${currentProjectDetails.close_in} ${currentProjectDetails.close_in === 1 ? "month" : "months"}`}
                  onChange={(val: number) => void handleChange({ close_in: val })}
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
          <SettingsControlItem
            className="pl-9"
            title={t("project_settings.automations.auto-close.auto_close_status")}
            control={
              <div className="w-48">
                <CustomSearchSelect
                  value={currentProjectDetails.close_state ?? defaultState}
                  label={
                    <div className="flex items-center gap-2">
                      {selectedOption ? (
                        <StateGroupIcon
                          stateGroup={selectedOption.group}
                          color={selectedOption.color}
                          size={EIconSize.LG}
                        />
                      ) : currentDefaultState ? (
                        <StateGroupIcon
                          stateGroup={currentDefaultState.group}
                          color={currentDefaultState.color}
                          size={EIconSize.LG}
                        />
                      ) : (
                        <StatePropertyIcon className="h-3.5 w-3.5 text-secondary" />
                      )}
                      {selectedOption?.name
                        ? selectedOption.name
                        : (currentDefaultState?.name ?? <span className="text-secondary">{t("state")}</span>)}
                    </div>
                  }
                  onChange={(val: string) => void handleChange({ close_state: val })}
                  options={options}
                  disabled={!multipleOptions}
                  input
                />
              </div>
            }
          />
        </>
      )}
    </>
  );
});
