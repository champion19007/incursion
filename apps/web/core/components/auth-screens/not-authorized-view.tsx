/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { StatusPage } from "@/components/common/status-page";

export const NotAuthorizedView = () => (
  <StatusPage
    scene="locked"
    title="You don’t have access to this page"
    description="Your role does not allow it. Ask an admin if you need it."
  />
);
