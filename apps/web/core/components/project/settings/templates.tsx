/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import { PriorityIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { CustomMenu } from "@incursion/ui";
import { AgileDialog, agileField, agileInput, agileTextarea } from "@/components/agile/primitives";
import { askFirst } from "@/components/common/confirm";
import { PriorityDropdown } from "@/components/dropdowns/priority";
import { IssueLabelSelect } from "@/components/issues/select";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD } from "@/components/settings/section";
import { explained } from "@/edge/refusals";
import { useCommandPalette } from "@/hooks/store/use-command-palette";

type TPriority = "urgent" | "high" | "medium" | "low" | "none";
type TTemplate = {
  id?: string;
  name: string;
  title: string;
  description_html: string;
  priority: TPriority;
  label_ids: string[];
};

const EMPTY: TTemplate = { name: "", title: "", description_html: "", priority: "none", label_ids: [] };

/** Plain text to the editor's HTML (one paragraph per line), and back for editing. */
const toHtml = (text: string) =>
  text
    .split("\n")
    .map((line) => `<p>${line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</p>`)
    .join("");
const toText = (html: string) =>
  html
    .replaceAll(/<\/p>\s*<p>/g, "\n")
    .replaceAll(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

/** Project settings > Templates: ready-made work items that pre-fill the create form. */
export const ProjectTemplates = observer(function ProjectTemplates(props: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { workspaceSlug, projectId } = props;
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/templates`;
  const list = useSWR(projectId ? ["templates", projectId] : null, async () => {
    const response = await fetch(base, { credentials: "same-origin" });
    if (!response.ok) throw new Error("Templates did not load");
    return ((await response.json()) as { templates?: TTemplate[] }).templates ?? [];
  });
  const { openCreateIssueFromTemplate } = useCommandPalette();
  const router = useRouter();
  const [editing, setEditing] = useState<(TTemplate & { text: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (path: string, method: string, body?: unknown) => {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Not saved",
        message: String(explained(data).error ?? "Please try again."),
      });
      return false;
    }
    await list.mutate();
    return true;
  };

  const save = async () => {
    if (!editing?.name.trim()) return;
    const body = {
      name: editing.name,
      title: editing.title,
      description_html: editing.text.trim() ? toHtml(editing.text) : "",
      priority: editing.priority,
      label_ids: editing.label_ids,
    };
    setBusy(true);
    if (await send(editing.id ? `${base}/${editing.id}` : base, editing.id ? "PATCH" : "POST", body)) setEditing(null);
    setBusy(false);
  };

  const remove = async (template: TTemplate) => {
    const yes = await askFirst({
      title: "Delete template",
      content: `Delete "${template.name}"? Work items made from it stay.`,
      action: "Delete",
    });
    if (yes) await send(`${base}/${template.id}`, "DELETE");
  };

  // The create form lives on the project's pages (not in settings): go there, and it opens filled in.
  const use = (template: TTemplate) => {
    openCreateIssueFromTemplate({
      project_id: projectId,
      name: template.title,
      description_html: template.description_html,
      priority: template.priority,
      label_ids: template.label_ids,
    });
    router.push(`/${workspaceSlug}/projects/${projectId}/issues`);
  };

  const templates = list.data ?? [];
  const add = () => setEditing({ ...EMPTY, text: "" });
  return (
    <div className="flex w-full flex-col gap-y-6">
      <SettingsHeading
        title="Templates"
        description="Ready-made work items, such as a bug report, that fill in the create form so everyone starts the same way."
        control={
          <Button variant="primary" size="lg" onClick={add}>
            New template
          </Button>
        }
      />
      {!list.data ? (
        <SettingsLoading error={list.error} onRetry={list.mutate} />
      ) : templates.length === 0 ? (
        <EmptyStateCompact
          assetKey="work-item"
          title="No templates yet"
          description="Save the title, description, priority and labels you type again and again, then start from them in one click."
          actions={[{ label: "New template", onClick: add }]}
          rootClassName={`${SETTINGS_CARD} py-10`}
        />
      ) : (
        <ul className={SETTINGS_CARD}>
          {templates.map((template) => (
            <li key={template.id} className="flex items-center gap-3 px-4 py-3">
              <PriorityIcon priority={template.priority} size={14} className="shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-14 font-medium text-primary">{template.name}</span>
                <span className="truncate text-13 text-secondary">
                  {template.title ? `Starts as "${template.title.trim()}"` : "No title"}
                  {template.label_ids.length > 0 &&
                    ` · ${template.label_ids.length} ${template.label_ids.length === 1 ? "label" : "labels"}`}
                </span>
              </div>
              <Button variant="secondary" size="lg" onClick={() => use(template)}>
                Use template
              </Button>
              <CustomMenu ellipsis ariaLabel={`Actions for ${template.name}`} placement="bottom-end" closeOnSelect>
                <CustomMenu.MenuItem
                  onClick={() => setEditing({ ...template, text: toText(template.description_html) })}
                >
                  Edit
                </CustomMenu.MenuItem>
                <CustomMenu.MenuItem onClick={() => void remove(template)}>Delete</CustomMenu.MenuItem>
              </CustomMenu>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <AgileDialog title={editing.id ? "Edit template" : "New template"} onClose={() => setEditing(null)}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className={agileField}>
              Template name
              <input
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- the first thing to fill in once the dialog opens
                autoFocus
                required
                value={editing.name}
                onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                placeholder="For example, Bug report"
                className={agileInput}
              />
            </label>
            <label className={agileField}>
              Work item title
              <input
                value={editing.title}
                onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                placeholder="What the title starts with, for example Bug: "
                className={agileInput}
              />
            </label>
            <label className={agileField}>
              Description
              <textarea
                value={editing.text}
                onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                placeholder={"Steps to reproduce:\nExpected:\nActual:"}
                rows={6}
                className={agileTextarea}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="h-7">
                <PriorityDropdown
                  value={editing.priority}
                  onChange={(priority) => setEditing({ ...editing, priority })}
                  buttonVariant="border-with-text"
                />
              </div>
              <div className="h-7">
                <IssueLabelSelect
                  projectId={projectId}
                  value={editing.label_ids}
                  onChange={(label_ids) => setEditing({ ...editing, label_ids })}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="xl" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="xl" loading={busy} disabled={!editing.name.trim()}>
                Save template
              </Button>
            </div>
          </form>
        </AgileDialog>
      )}
    </div>
  );
});
