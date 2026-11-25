/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { useProject } from "@/hooks/store/use-project";

type Props = { workspaceSlug: string; projectId: string; disabled: boolean };

/** Project settings > General: due dates within this many days show in amber (Taiga's due date bands). */
export const DueSoonSetting = observer(function DueSoonSetting(props: Props) {
  const { workspaceSlug, projectId, disabled } = props;
  const { getProjectById, updateProject } = useProject();
  const current = getProjectById(projectId)?.due_soon_days ?? 0;
  const [draft, setDraft] = useState(String(current));

  const save = async () => {
    const days = Number(draft);
    if (!Number.isInteger(days) || days < 0 || days > 365) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Choose 0 to 365 days", message: "0 turns the warning off." });
      setDraft(String(current));
      return;
    }
    if (days === current) return;
    try {
      await updateProject(workspaceSlug, projectId, { due_soon_days: days });
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Due date warning updated." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not save", message: "Please try again." });
      setDraft(String(current));
    }
  };

  return (
    <div className="mt-8 flex flex-col gap-1 border-t border-subtle pt-6">
      <h4 className="text-13 font-medium">Due date warning</h4>
      <p className="text-12 text-secondary">
        Overdue work shows its due date in red. Work due within this many days shows it in amber. 0 turns this off.
      </p>
      <label className="mt-2 flex items-center gap-2 text-13">
        <input
          type="number"
          min={0}
          max={365}
          aria-label="Days before the due date"
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="w-20 rounded-sm border border-subtle bg-surface-1 px-2 py-1"
        />
        days before the due date
      </label>
    </div>
  );
});
