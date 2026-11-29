/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { WorkspaceSettingsTabHeader } from "@/components/settings/workspace/tab-header";
import { useUserPermissions } from "@/hooks/store/user";

type TLabels = { labels: { name: string; color: string; projects: number }[]; projects: number };

/** Workspace settings > Labels (admins): labels across projects, and one label added to every project. */
function WorkspaceLabelsPage() {
  const { workspaceSlug } = useParams();
  const url = `/api/workspaces/${encodeURIComponent(workspaceSlug?.toString() ?? "")}/labels/everywhere`;
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const data = useSWR(isAdmin && workspaceSlug ? ["workspace-labels", url] : null, async () => {
    const response = await fetch(url, { credentials: "same-origin" });
    return (await response.json()) as TLabels;
  });
  const [name, setName] = useState("");
  const [color, setColor] = useState("#3f76ff");

  const addEverywhere = async (labelName: string, labelColor: string) => {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: labelName, color: labelColor }),
    });
    const body = (await response.json().catch(() => ({}))) as { added?: number; error?: string };
    if (!response.ok) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not added", message: body.error ?? "Please try again." });
      return;
    }
    setToast({
      type: TOAST_TYPE.SUCCESS,
      title: body.added
        ? `Added to ${body.added} project${body.added === 1 ? "" : "s"}`
        : "Every project has it already",
    });
    setName("");
    await data.mutate();
  };

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView section="settings" className="h-auto" />;
  const total = data.data?.projects ?? 0;

  return (
    <SettingsContentWrapper header={<WorkspaceSettingsTabHeader tab="labels" />} hugging>
      <WorkspacePageHead title="Labels" />
      <div className="flex w-full flex-col gap-y-4">
        <SettingsHeading
          title="Labels"
          description="Labels used across your projects. Add one to every project at once so the whole workspace shares it."
        />
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) void addEverywhere(name, color);
          }}
        >
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
            aria-label="Label colour"
            className="h-8 w-10 rounded-sm border border-subtle bg-transparent"
          />
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Label name, e.g. bug"
            aria-label="Label name"
            className="w-64 rounded-md border border-subtle bg-transparent px-3 py-1.5 text-13"
          />
          <Button variant="primary" size="sm" type="submit" disabled={!name.trim()}>
            Add to all projects
          </Button>
        </form>
        <ul className="flex flex-col divide-y divide-subtle rounded-md border border-subtle">
          {(data.data?.labels ?? []).map((label) => (
            <li key={label.name} className="flex items-center gap-3 px-4 py-2 text-13">
              <span className="size-3 rounded-full" style={{ backgroundColor: label.color }} aria-hidden="true" />
              <span className="flex-1">{label.name}</span>
              <span className="text-12 text-secondary">
                {label.projects} of {total} projects
              </span>
              {label.projects < total && (
                <Button variant="secondary" size="sm" onClick={() => void addEverywhere(label.name, label.color)}>
                  Add to the rest
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(WorkspaceLabelsPage);
