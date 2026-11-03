/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Suspense } from "react";
import { useTheme } from "next-themes";
import { SWRConfig } from "swr";
// Plane Imports
import { WEB_SWR_CONFIG } from "@plane/constants";
import { TranslationProvider } from "@plane/i18n";
import { Toast } from "@plane/propel/toast";
// helpers
import { resolveGeneralTheme } from "@plane/utils";
// mobx store provider
import { StoreProvider } from "@/lib/store-context";
import { AppLoader } from "@/components/common/app-loader";
import AppProgressBar from "@/lib/b-progress/AppProgressBar";
import StoreWrapper from "@/lib/wrappers/store-wrapper";
import InstanceWrapper from "@/lib/wrappers/instance-wrapper";

export interface IAppProvider {
  children: React.ReactNode;
}

export function AppProvider(props: IAppProvider) {
  const { children } = props;
  // themes
  const { resolvedTheme } = useTheme();

  return (
    <StoreProvider>
      <Suspense fallback={<AppLoader />}>
        <AppProgressBar />
        <TranslationProvider>
          <Toast theme={resolveGeneralTheme(resolvedTheme)} />
          <StoreWrapper>
            <InstanceWrapper>
              <SWRConfig value={WEB_SWR_CONFIG}>{children}</SWRConfig>
            </InstanceWrapper>
          </StoreWrapper>
        </TranslationProvider>
      </Suspense>
    </StoreProvider>
  );
}
