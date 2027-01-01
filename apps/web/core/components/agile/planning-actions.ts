// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useCallback, useState } from "react";
import { mutate } from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { planningError } from "@/components/planning/styles";
import { useUserPermissions } from "@/hooks/store/user";
import { agileService } from "@/services/agile.service";
import type { AgileItem } from "@/services/agile.service";

/** Runs one change at a time, loads the project's agile lists again and says how it went. */
export function useAgileAction(workspaceSlug: string, projectId: string) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (work: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      try {
        await work();
        await mutate(
          (key) =>
            Array.isArray(key) &&
            String(key[0]).startsWith("agile-") &&
            key[1] === workspaceSlug &&
            key[2] === projectId
        );
        if (done) setToast({ type: TOAST_TYPE.SUCCESS, title: done });
        return true;
      } catch (cause) {
        setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: planningError(cause) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [workspaceSlug, projectId]
  );
  return { busy, run };
}

/** Guests look; members and admins plan. */
export function useCanPlan(workspaceSlug: string, projectId: string) {
  const { allowPermissions } = useUserPermissions();
  return allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug,
    projectId
  );
}

/** Saves points per estimation role and leaves the item's other details as they are. */
export const savePoints = (
  workspaceSlug: string,
  projectId: string,
  item: AgileItem,
  points: Record<string, string | null>
) => agileService.saveItem(workspaceSlug, projectId, item.id, { version: item.version, role_points: points });

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

/** "5 – 19 Jan", or null for a sprint without dates. */
export const sprintDates = (cycle: { start_date: string | null; end_date: string | null }) =>
  cycle.start_date && cycle.end_date
    ? dayFormat.formatRange(new Date(cycle.start_date), new Date(cycle.end_date))
    : null;
