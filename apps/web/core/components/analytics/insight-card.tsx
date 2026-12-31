/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IAnalyticsResponseFields } from "@incursion/types";
import { Loader } from "@incursion/ui";
import { StatTile } from "@/components/common/stat-tile";

export type InsightCardProps = {
  data?: IAnalyticsResponseFields;
  label: string;
  isLoading?: boolean;
};

function InsightCard({ data, label, isLoading = false }: InsightCardProps) {
  if (isLoading) return <Loader.Item height="92px" width="100%" />;
  return <StatTile title={label} value={data?.count ?? 0} />;
}

export default InsightCard;
