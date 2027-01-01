/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import { ISSUE_DISPLAY_PROPERTIES } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
// types
import type { IIssueDisplayProperties } from "@incursion/types";
// components
import { FilterHeader } from "../helpers/filter-header";

type Props = {
  displayProperties: IIssueDisplayProperties;
  displayPropertiesToRender: (keyof IIssueDisplayProperties)[];
  handleUpdate: (updatedDisplayProperties: Partial<IIssueDisplayProperties>) => void;
  cycleViewDisabled?: boolean;
  isEpic?: boolean;
  /** Left off the cards because the board says them already, so turning them on or off does nothing. */
  shownByBoard?: (keyof IIssueDisplayProperties)[];
};

export const FilterDisplayProperties = observer(function FilterDisplayProperties(props: Props) {
  const {
    displayProperties,
    displayPropertiesToRender,
    handleUpdate,
    cycleViewDisabled = false,
    isEpic = false,
    shownByBoard = [],
  } = props;
  // hooks
  const { t } = useTranslation();
  // states
  const [previewEnabled, setPreviewEnabled] = React.useState(true);

  // Only what this page shows, without cycles where the project has them off.
  const filteredDisplayProperties = ISSUE_DISPLAY_PROPERTIES.filter(
    ({ key }) => displayPropertiesToRender.includes(key) && !(key === "cycle" && cycleViewDisabled)
    // oxlint-disable-next-line oxc/no-map-spread
  ).map((property) => {
    if (isEpic && property.key === "sub_issue_count") {
      return { ...property, titleTranslationKey: "issue.display.properties.work_item_count" };
    }
    return property;
  });

  return (
    <>
      <FilterHeader
        title={t("issue.display.properties.label")}
        isPreviewEnabled={previewEnabled}
        handleIsPreviewEnabled={() => setPreviewEnabled(!previewEnabled)}
      />
      {previewEnabled && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {filteredDisplayProperties.map((displayProperty) => (
            <button
              key={displayProperty.key}
              type="button"
              disabled={shownByBoard.includes(displayProperty.key)}
              title={
                shownByBoard.includes(displayProperty.key) ? t("issue.display.properties.shown_by_board") : undefined
              }
              className={`rounded-md border px-2 py-0.5 text-11 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                displayProperties?.[displayProperty.key]
                  ? "border-transparent bg-layer-3 text-primary"
                  : "border-dashed border-subtle text-tertiary hover:text-secondary"
              }`}
              onClick={() =>
                handleUpdate({
                  [displayProperty.key]: !displayProperties?.[displayProperty.key],
                })
              }
            >
              {t(displayProperty.titleTranslationKey)}
            </button>
          ))}
        </div>
      )}
    </>
  );
});
