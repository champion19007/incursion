/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const NAMES = { Win: "Windows", Mac: "MacOS", Linux: "Linux" };

/** Whether this is a phone or tablet, and otherwise which system the computer runs. */
export const usePlatformOS = () => {
  const { userAgent } = window.navigator;
  if (/iPhone|iPad|iPod|Android/i.test(userAgent)) return { isMobile: true, platform: "" };
  const name = Object.entries(NAMES).find(([mark]) => userAgent.includes(mark))?.[1];
  return { isMobile: false, platform: name ?? "Unknown" };
};
