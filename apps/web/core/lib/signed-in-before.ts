/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const KEY = "incursion:signed-in";

/** Whether this browser has signed in here; until then "/" opens on Create your account. */
export const hasSignedInBefore = () => {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return true;
  }
};

/** Notes that someone has signed in with this browser. */
export const rememberSignIn = () => {
  try {
    window.localStorage.setItem(KEY, "1");
  } catch {
    // Storage blocked: hasSignedInBefore() then answers yes, so nothing is lost.
  }
};
