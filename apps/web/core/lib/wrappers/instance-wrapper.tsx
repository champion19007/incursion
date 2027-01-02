/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
// components
import { LogoSpinner } from "@/components/common/logo-spinner";
import { MaintenanceView } from "@/components/instance";
// hooks
import { useInstance } from "@/hooks/store/use-instance";

type TInstanceWrapper = {
  children: ReactNode;
};

const InstanceWrapper = observer(function InstanceWrapper(props: TInstanceWrapper) {
  const { children } = props;
  // store
  const { isLoading, instance, error, fetchInstanceInfo } = useInstance();

  const { isLoading: isInstanceSWRLoading, error: instanceSWRError } = useSWR(
    "INSTANCE_INFORMATION",
    async () => await fetchInstanceInfo(),
    {
      revalidateOnFocus: false,
      // Keeps trying, so the app opens by itself once the server is back.
      onErrorRetry: (_error, _key, _config, revalidate, { retryCount }) =>
        void setTimeout(() => void revalidate({ retryCount }), 5_000),
    }
  );

  // Before the loading state, which each new try would otherwise show again.
  if (instanceSWRError && !instance) return <MaintenanceView />;

  // loading state
  if ((isLoading || isInstanceSWRLoading) && !instance)
    return (
      <div className="relative flex h-screen w-full items-center justify-center">
        <LogoSpinner />
      </div>
    );

  // something went wrong while in the request
  if (error && error?.status === "error") return <>{children}</>;

  return <>{children}</>;
});

export default InstanceWrapper;
