/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Button } from "@incursion/propel/button";
import { StatusPage } from "@/components/common/status-page";
import DefaultLayout from "@/layouts/default-layout";

export const MaintenanceView = () => (
  <DefaultLayout>
    <StatusPage
      scene="offline"
      title="Incursion can’t connect to its server"
      description="The server may be starting, or is unavailable for now. This page opens by itself once the server answers."
    >
      <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
        Try again
      </Button>
    </StatusPage>
  </DefaultLayout>
);
