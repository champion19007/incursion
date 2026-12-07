/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { cn } from "@plane/utils";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { WORKSPACE_MODE_OPTIONS, type TWorkspaceMode, workspaceModeOf } from "@/lib/workspace-mode";

/** Workspace settings > General: Startup (like Linear), Combined, or Enterprise (like Jira). */
export const WorkspaceModePicker = observer(function WorkspaceModePicker() {
  const { currentWorkspace, updateWorkspace } = useWorkspace();
  const { allowPermissions } = useUserPermissions();
  const [saving, setSaving] = useState<TWorkspaceMode | null>(null);
  if (!currentWorkspace) return null;
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const current = workspaceModeOf(currentWorkspace.mode);

  const choose = async (mode: TWorkspaceMode) => {
    if (!isAdmin || mode === current || saving) return;
    setSaving(mode);
    try {
      await updateWorkspace(currentWorkspace.slug, { mode });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Mode changed",
        message: "Everyone in the workspace now sees this layout. Nothing was deleted.",
      });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Mode not changed", message: "Please try again." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="mt-10 flex flex-col gap-3 border-t border-subtle pt-8" aria-labelledby="workspace-mode-title">
      <div>
        <h3 id="workspace-mode-title" className="text-16 font-medium text-primary">
          Mode
        </h3>
        <p className="text-13 text-tertiary">
          How much of Incursion this workspace shows. Switching hides or shows features for everyone; it never deletes
          anything.
        </p>
      </div>
      <div role="radiogroup" aria-labelledby="workspace-mode-title" className="grid gap-3 sm:grid-cols-3">
        {WORKSPACE_MODE_OPTIONS.map((option) => {
          const selected = option.value === current;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!isAdmin}
              onClick={() => void choose(option.value)}
              className={cn(
                "flex flex-col gap-1 rounded-lg border p-4 text-left transition-colors",
                selected ? "border-accent-strong bg-accent-subtle" : "border-subtle hover:bg-layer-transparent-hover",
                { "cursor-not-allowed opacity-70": !isAdmin && !selected }
              )}
            >
              <span className="text-14 font-medium text-primary">
                {option.title}
                {saving === option.value && <span className="ml-2 text-12 text-tertiary">Saving…</span>}
              </span>
              <span className="text-12 text-secondary">{option.description}</span>
            </button>
          );
        })}
      </div>
      {!isAdmin && <p className="text-12 text-tertiary">Only workspace admins can change the mode.</p>}
    </section>
  );
});
