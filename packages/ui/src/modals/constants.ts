/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export enum EModalPosition {
  // On phones every dialog is a sheet that rises from the bottom edge.
  TOP = "flex items-end justify-center text-center min-h-full pt-10 md:min-h-0 md:items-center md:pt-0 md:mx-4 md:my-20",
  CENTER = "flex items-end justify-center pt-10 min-h-full md:items-center md:p-4",
}

export enum EModalWidth {
  SM = "sm:max-w-sm",
  MD = "sm:max-w-md",
  LG = "sm:max-w-lg",
  XL = "sm:max-w-xl",
  XXL = "sm:max-w-2xl",
  XXXL = "sm:max-w-3xl",
  XXXXL = "sm:max-w-4xl",
  VXL = "sm:max-w-5xl",
  VIXL = "sm:max-w-6xl",
  VIIXL = "sm:max-w-7xl",
}
