/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// plane imports
import { STATE_GROUPS } from "@plane/constants";
// types
import { useTranslation } from "@plane/i18n";
import type { IUserStateDistribution } from "@plane/types";
import { StatTile } from "@/components/common/stat-tile";
// constants

type Props = {
  stateDistribution: IUserStateDistribution[];
};

export function ProfileWorkload({ stateDistribution }: Props) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2">
      <h3 className="text-14 font-medium text-primary">{t("profile.stats.workload")}</h3>
      <div className="grid grid-cols-2 justify-stretch gap-4 max-md:gap-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {stateDistribution.map((group) => (
          <StatTile
            key={group.state_group}
            title={
              group.state_group === "unstarted"
                ? "Not started"
                : group.state_group === "started"
                  ? "Working on"
                  : STATE_GROUPS[group.state_group].label
            }
            value={group.state_count}
            mark={
              <span
                className="size-2.5 flex-shrink-0 rounded-full"
                style={{ backgroundColor: STATE_GROUPS[group.state_group].color }}
              />
            }
          />
        ))}
      </div>
    </div>
  );
}
