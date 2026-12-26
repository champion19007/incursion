/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import AnalyticsWrapper from "../analytics-wrapper";
import TotalInsights from "../total-insights";
import ActiveProjects from "./active-projects";
import ProjectInsights from "./project-insights";

function Overview() {
  return (
    <AnalyticsWrapper i18nTitle="common.overview" description="What your workspace holds, and how much of it is done.">
      <TotalInsights analyticsType="overview" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ProjectInsights />
        <ActiveProjects />
      </div>
    </AnalyticsWrapper>
  );
}

export { Overview };
