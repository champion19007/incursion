/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { ISSUE_LAYOUTS } from "@incursion/constants";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { Tooltip } from "@incursion/propel/tooltip";
import type { EIssueLayoutTypes } from "@incursion/types";
import { cn } from "@incursion/utils";
// components
import { IssueLayoutIcon } from "@/components/issues/issue-layouts/layout-icon";

type Props = {
  layouts: EIssueLayoutTypes[];
  onChange: (layout: EIssueLayoutTypes) => void;
  selectedLayout: EIssueLayoutTypes | undefined;
};

export function LayoutSelection(props: Props) {
  const { layouts, onChange, selectedLayout } = props;
  const { isMobile } = usePlatformOS();
  const { t } = useTranslation();
  const handleOnChange = (layoutKey: EIssueLayoutTypes) => {
    if (selectedLayout !== layoutKey) {
      onChange(layoutKey);
    }
  };

  return (
    <div data-tour="layouts" className="flex items-center gap-0.5 rounded-lg border border-subtle p-0.5">
      {ISSUE_LAYOUTS.filter((l) => layouts.includes(l.key)).map((layout) => (
        <Tooltip key={layout.key} tooltipContent={t(layout.i18n_title)} isMobile={isMobile}>
          <button
            type="button"
            data-tour={`layout-${layout.key}`}
            aria-label={t(layout.i18n_title)}
            aria-pressed={selectedLayout === layout.key}
            className={cn(
              "group grid h-6 w-7 place-items-center overflow-hidden rounded-md transition-colors hover:bg-layer-transparent-hover",
              {
                "bg-layer-transparent-active hover:bg-layer-transparent-active": selectedLayout === layout.key,
              }
            )}
            onClick={() => handleOnChange(layout.key)}
          >
            <IssueLayoutIcon
              layout={layout.key}
              size={14}
              strokeWidth={2}
              className={`size-3.5 ${selectedLayout == layout.key ? "text-primary" : "text-secondary"}`}
            />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
