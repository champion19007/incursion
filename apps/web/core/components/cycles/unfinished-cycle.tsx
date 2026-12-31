/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import type { ICycle } from "@incursion/types";
import { useCycle } from "@/hooks/store/use-cycle";
import { useUserPermissions } from "@/hooks/store/user";
import { openWorkItems, TransferIssuesModal } from "./transfer-issues-modal";

type Props = { workspaceSlug: string; projectId: string; completedCycleIds: string[] };

/** The cycle that ended last, while it still has open work: says so, and moves the work on. */
export const UnfinishedCycle = observer(function UnfinishedCycle({
  workspaceSlug,
  projectId,
  completedCycleIds,
}: Props) {
  const { getCycleById } = useCycle();
  const { allowPermissions } = useUserPermissions();
  const [choosing, setChoosing] = useState(false);
  const canMove = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.PROJECT,
    workspaceSlug,
    projectId
  );
  const last = completedCycleIds
    .map((id) => getCycleById(id))
    .filter((cycle): cycle is ICycle => cycle !== null)
    .reduce<ICycle | null>((a, b) => (a && String(a.end_date) >= String(b.end_date) ? a : b), null);
  const open = last ? openWorkItems(last) : 0;
  // Stays while the dialog is open: the count reaches 0 before the dialog has said it is done.
  if (!last || !canMove || (open <= 0 && !choosing)) return null;
  return (
    <div className="mx-4 mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-subtle bg-layer-1 px-4 py-3">
      <p className="min-w-0 text-13 text-secondary">
        <span className="font-medium text-primary">{last.name}</span> has ended with {open} open work item
        {open === 1 ? "" : "s"}.
      </p>
      <Button variant="primary" size="lg" onClick={() => setChoosing(true)}>
        Move to another cycle
      </Button>
      <TransferIssuesModal isOpen={choosing} handleClose={() => setChoosing(false)} cycleId={last.id} />
    </div>
  );
});
