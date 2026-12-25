/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { redirect } from "react-router";

export const clientLoader = () => {
  // The query keeps "/" on Log in: without one, a browser that never signed in is sent to /sign-up.
  throw redirect("/?sign-in");
};

export default function SignIn() {
  return null;
}
