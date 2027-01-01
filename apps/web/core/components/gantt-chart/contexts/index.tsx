/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { createContext, useContext } from "react";
import type { TTimelineType } from "@incursion/types";

export const TimeLineTypeContext = createContext<TTimelineType | undefined>(undefined);

/** Which kind of timeline this component is inside. */
export const useTimeLineType = () => {
  const timelineType = useContext(TimeLineTypeContext);
  return timelineType;
};
