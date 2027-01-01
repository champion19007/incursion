/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { cn } from "@incursion/utils";
import { SettingsSection } from "@/components/settings/section";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { WORKSPACE_MODE_OPTIONS, type TWorkspaceMode, modeKind } from "@/lib/workspace-mode";

/**
 * Workspace settings > General: the default layout (Simple or Project manager) for people who have
 * not picked their own yet in the welcome question or Settings › Preferences.
 */
export const WorkspaceModePicker = observer(function WorkspaceModePicker() {
  const { currentWorkspace, updateWorkspace } = useWorkspace();
  const { allowPermissions } = useUserPermissions();
  const [saving, setSaving] = useState<TWorkspaceMode | null>(null);
  if (!currentWorkspace) return null;
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const currentKind = modeKind(currentWorkspace.mode);

  const choose = async (mode: TWorkspaceMode) => {
    if (!isAdmin || modeKind(mode) === currentKind || saving) return;
    setSaving(mode);
    try {
      await updateWorkspace(currentWorkspace.slug, { mode });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Default layout changed",
        message: "People who have not picked their own layout now see this one. Nothing was deleted.",
      });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Default layout not changed", message: "Please try again." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <SettingsSection
      title="Default layout"
      description="What people see until they pick their own layout in Settings › Preferences. It never deletes anything."
      card={false}
    >
      <div role="radiogroup" aria-label="Default layout" className="grid gap-3 sm:grid-cols-2">
        {WORKSPACE_MODE_OPTIONS.map((option) => {
          const selected = option.kind === currentKind;
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors",
                selected ? "border-accent-strong bg-accent-subtle" : "border-subtle bg-layer-2 hover:bg-layer-2-hover",
                { "cursor-not-allowed opacity-70": !isAdmin && !selected }
              )}
            >
              <span className="flex items-center gap-2 text-13 font-semibold text-primary">
                <input
                  type="radio"
                  name="default-layout"
                  checked={selected}
                  disabled={!isAdmin}
                  onChange={() => void choose(option.value)}
                />
                {option.title}
                {saving === option.value && <span className="font-normal text-12 text-tertiary">Saving…</span>}
              </span>
              <span className="text-12 text-secondary">{option.description}</span>
            </label>
          );
        })}
      </div>
      {!isAdmin && <p className="mt-2 text-12 text-tertiary">Only workspace admins can change the default layout.</p>}
    </SettingsSection>
  );
});
