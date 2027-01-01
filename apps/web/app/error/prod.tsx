/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Button } from "@incursion/propel/button";
import { StatusPage } from "@/components/common/status-page";
import DefaultLayout from "@/layouts/default-layout";

export const ProdErrorComponent = ({ onGoHome }: { onGoHome: () => void }) => (
  <DefaultLayout>
    <StatusPage
      scene="broken"
      title="Something went wrong"
      description="Try refreshing the page. If it keeps happening, use Help > Send feedback once you are back in, or tell your workspace admin what you were doing."
    >
      <Button variant="secondary" size="lg" onClick={() => window.location.reload()}>
        Refresh
      </Button>
      <Button variant="primary" size="lg" onClick={onGoHome}>
        Go to home
      </Button>
    </StatusPage>
  </DefaultLayout>
);
