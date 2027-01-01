/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import {
  EUserPermissions,
  EUserPermissionsLevel,
  LABEL_COLOR_OPTIONS,
  getRandomLabelColor,
} from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { cn } from "@incursion/utils";
import { AgileDialog, agileField, agileInput } from "@/components/agile/primitives";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { ToolbarSearch } from "@/components/common/labelled-control";
import { WorkspacePageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD } from "@/components/settings/section";
import { useUserPermissions } from "@/hooks/store/user";

type TLabels = { labels: { name: string; color: string; projects: number }[]; projects: number };

/** Name and colour of a label that goes to every project. */
function LabelForm({
  onAdd,
  onCancel,
}: {
  onAdd: (name: string, color: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(getRandomLabelColor);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void onAdd(name.trim(), color).finally(() => setBusy(false));
      }}
    >
      <label className={agileField}>
        Name
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
          autoFocus
          required
          pattern=".*\S.*"
          maxLength={255}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="For example, bug"
          className={agileInput}
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-13 font-medium text-primary">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {LABEL_COLOR_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              aria-label={`Colour ${option}`}
              aria-pressed={color === option}
              onClick={() => setColor(option)}
              className={cn(
                "ring-offset-surface-1 size-7 rounded-full ring-offset-2",
                color === option && "ring-2 ring-accent-strong"
              )}
              style={{ backgroundColor: option }}
            />
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="xl" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="xl" loading={busy} disabled={!name.trim()}>
          Add to all projects
        </Button>
      </div>
    </form>
  );
}

/** Workspace settings > Labels (admins): labels across projects, and one label added to every project. */
function WorkspaceLabelsPage() {
  const { workspaceSlug } = useParams();
  const url = `/api/workspaces/${encodeURIComponent(workspaceSlug?.toString() ?? "")}/labels/everywhere`;
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE);
  const data = useSWR(isAdmin && workspaceSlug ? ["workspace-labels", url] : null, async () => {
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) throw new Error("Labels did not load");
    return (await response.json()) as TLabels;
  });
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");

  const addEverywhere = async (name: string, color: string) => {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, color }),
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
    setAdding(false);
    await data.mutate();
  };

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView />;
  const total = data.data?.projects ?? 0;
  const labels = data.data?.labels ?? [];
  const shown = labels.filter((label) => label.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Labels" />
      <div className="flex w-full flex-col gap-y-6">
        <SettingsHeading
          title="Labels"
          description="The labels your projects use. Add one to every project at once so the whole workspace shares it."
          control={
            <Button variant="primary" size="lg" onClick={() => setAdding(true)}>
              Add label
            </Button>
          }
        />
        {!data.data ? (
          <SettingsLoading error={data.error} onRetry={data.mutate} />
        ) : labels.length === 0 ? (
          <EmptyStateCompact
            assetKey="label"
            title="No labels yet"
            description="Labels group work across projects, for example bug, design or urgent."
            actions={[{ label: "Add label", onClick: () => setAdding(true) }]}
            rootClassName={`${SETTINGS_CARD} py-10`}
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <ToolbarSearch value={search} onChange={setSearch} placeholder="Search labels" />
              <span className="text-12 text-secondary">
                {shown.length === 1 ? "1 label" : `${shown.length} labels`}
              </span>
            </div>
            <ul className={SETTINGS_CARD}>
              {shown.map((label) => (
                <li key={label.name} className="flex min-h-13 items-center gap-3 px-4 py-2 text-13">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: label.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium text-primary">{label.name}</span>
                  <span className="shrink-0 text-12 text-secondary">
                    {label.projects === total ? "In every project" : `In ${label.projects} of ${total} projects`}
                  </span>
                  {label.projects < total && (
                    <Button variant="secondary" size="lg" onClick={() => void addEverywhere(label.name, label.color)}>
                      Add to the rest
                    </Button>
                  )}
                </li>
              ))}
              {shown.length === 0 && (
                <li className="px-4 py-6 text-center text-13 text-secondary">No label matches.</li>
              )}
            </ul>
          </div>
        )}
      </div>
      {adding && (
        <AgileDialog title="Add a label to every project" onClose={() => setAdding(false)}>
          <LabelForm onAdd={addEverywhere} onCancel={() => setAdding(false)} />
        </AgileDialog>
      )}
    </SettingsContentWrapper>
  );
}

export default observer(WorkspaceLabelsPage);
