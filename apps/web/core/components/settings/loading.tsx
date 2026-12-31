// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { Button } from "@incursion/propel/button";
import { Skeleton } from "@incursion/propel/skeleton";
import { cn } from "@incursion/utils";
import { SettingsControlItem } from "./control-item";
import { SETTINGS_CARD } from "./section";

type Props = {
  /** Why it did not load. Shows the message in place of the outline. */
  error?: unknown;
  onRetry?: () => unknown;
  rows?: number;
  className?: string;
};

/** Stands in for a card of settings until it loads, and says so when it does not. */
export function SettingsLoading({ error, onRetry, rows = 3, className }: Props) {
  if (error)
    return (
      <div role="alert" className={cn(SETTINGS_CARD, className)}>
        <SettingsControlItem
          title="This did not load"
          description="Nothing was changed. Try again, and check your connection if it keeps happening."
          control={
            onRetry && (
              <Button variant="secondary" size="lg" onClick={() => void onRetry()}>
                Try again
              </Button>
            )
          }
        />
      </div>
    );
  return (
    <Skeleton className={cn(SETTINGS_CARD, className)}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center justify-between gap-8 px-4 py-4">
          <div className="flex flex-1 flex-col gap-2.5">
            <Skeleton.Item height="12px" width="30%" />
            <Skeleton.Item height="10px" width="60%" />
          </div>
          <Skeleton.Item height="20px" width="36px" />
        </div>
      ))}
    </Skeleton>
  );
}
