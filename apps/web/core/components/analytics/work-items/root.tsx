/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import AnalyticsWrapper from "../analytics-wrapper";
import TotalInsights from "../total-insights";
import CreatedVsResolved from "./created-vs-resolved";
import CustomizedInsights from "./customized-insights";
import WorkItemsInsightTable from "./workitems-insight-table";

function WorkItems() {
  return (
    <AnalyticsWrapper
      i18nTitle="sidebar.work_items"
      description="How work is moving: what comes in, what gets finished and where it sits."
    >
      <TotalInsights analyticsType="work-items" />
      <CreatedVsResolved />
      <CustomizedInsights />
      <WorkItemsInsightTable />
    </AnalyticsWrapper>
  );
}

export { WorkItems };
