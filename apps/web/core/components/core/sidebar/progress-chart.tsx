/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { AreaChart } from "@incursion/propel/charts/area-chart";
import type { TModuleCompletionChartDistribution } from "@incursion/types";
// local imports
import { burndownPoints } from "./burndown-points";

type Props = {
  distribution: TModuleCompletionChartDistribution;
  totalIssues: number;
  className?: string;
  plotTitle?: string;
};

function ProgressChart({ distribution, totalIssues, className = "", plotTitle = "work items" }: Props) {
  return (
    <div className={`flex w-full items-center justify-center ${className}`}>
      <AreaChart
        data={burndownPoints(distribution, totalIssues)}
        areas={[
          {
            key: "current",
            label: "Left",
            strokeColor: "#2563eb",
            fill: "#2563eb33",
            fillOpacity: 1,
            showDot: true,
            smoothCurves: true,
            strokeOpacity: 1,
            stackId: "bar-one",
          },
          {
            key: "ideal",
            label: "Steady pace",
            strokeColor: "#A9BBD0",
            fill: "#A9BBD0",
            fillOpacity: 0,
            showDot: true,
            smoothCurves: true,
            strokeOpacity: 1,
            stackId: "bar-two",
            style: {
              strokeDasharray: "6, 3",
              strokeWidth: 1,
            },
          },
        ]}
        xAxis={{ key: "name" }}
        yAxis={{ key: "current", label: `${plotTitle.charAt(0).toUpperCase()}${plotTitle.slice(1)} left` }}
        margin={{ top: 15, bottom: 30 }}
        className="h-[370px] w-full"
        legend={{
          align: "center",
          verticalAlign: "bottom",
          layout: "horizontal",
          wrapperStyles: {
            marginTop: 20,
          },
        }}
      />
    </div>
  );
}

export default ProgressChart;
