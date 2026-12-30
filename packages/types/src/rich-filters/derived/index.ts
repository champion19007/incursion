/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TFilterValue } from "../expression";
import type { TCoreAllAvailableDateFilterOperatorsForDisplay } from "./core";
import type { TExtendedAllAvailableDateFilterOperatorsForDisplay } from "./extended";

// COMPOSED SUPPORT TYPES --------

export type TAllAvailableDateFilterOperatorsForDisplay<V extends TFilterValue = TFilterValue> =
  | TCoreAllAvailableDateFilterOperatorsForDisplay<V>
  | TExtendedAllAvailableDateFilterOperatorsForDisplay<V>;

// RE-EXPORTS --------

export * from "./shared";
export * from "./core";
export * from "./extended";
