/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Suspense } from "react";
import { useTheme } from "next-themes";
import { SWRConfig } from "swr";
import { WEB_SWR_CONFIG } from "@incursion/constants";
import { TranslationProvider } from "@incursion/i18n";
import { Toast } from "@incursion/propel/toast";
// helpers
import { resolveGeneralTheme } from "@incursion/utils";
// mobx store provider
import { StoreProvider } from "@/lib/store-context";
import { AppLoader } from "@/components/common/app-loader";
import { ConfirmHost } from "@/components/common/confirm";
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
        <TranslationProvider>
          <Toast theme={resolveGeneralTheme(resolvedTheme)} />
          <ConfirmHost />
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
