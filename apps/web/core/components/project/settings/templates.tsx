/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { SettingsHeading } from "@/components/settings/heading";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useLabel } from "@/hooks/store/use-label";

type TPriority = "urgent" | "high" | "medium" | "low" | "none";
type TTemplate = {
  id?: string;
  name: string;
  title: string;
  description_html: string;
  priority: TPriority;
  label_ids: string[];
};

const PRIORITIES: TPriority[] = ["urgent", "high", "medium", "low", "none"];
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

/** Project settings > Templates: ready-made work items that pre-fill the create form (as in Linear). */
export const ProjectTemplates = observer(function ProjectTemplates(props: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { workspaceSlug, projectId } = props;
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/templates`;
  const list = useSWR(projectId ? ["templates", projectId] : null, async () => {
    const response = await fetch(base, { credentials: "same-origin" });
    return ((await response.json()) as { templates?: TTemplate[] }).templates ?? [];
  });
  const { getProjectLabels } = useLabel();
  const { openCreateIssueFromTemplate } = useCommandPalette();
  const router = useRouter();
  const [editing, setEditing] = useState<(TTemplate & { text: string }) | null>(null);
  const labels = getProjectLabels(projectId) ?? [];

  const send = async (path: string, method: string, body?: unknown) => {
    const response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: data.error ?? "Please try again." });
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
    if (await send(editing.id ? `${base}/${editing.id}` : base, editing.id ? "PATCH" : "POST", body)) setEditing(null);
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
  return (
    <div className="flex w-full flex-col gap-y-6">
      <SettingsHeading
        title="Templates"
        description="Ready-made work items, such as a bug report, that fill in the create form so everyone starts the same way."
        control={
          <Button variant="primary" size="lg" onClick={() => setEditing({ ...EMPTY, text: "" })}>
            New template
          </Button>
        }
      />
      <ul className="flex flex-col divide-y divide-subtle rounded-xl border border-subtle bg-layer-2">
        {templates.length === 0 && <li className="p-4 text-13 text-secondary">No templates yet.</li>}
        {templates.map((template) => (
          <li key={template.id} className="flex flex-wrap items-center gap-2 px-4 py-4">
            <div className="flex min-w-48 flex-1 flex-col gap-1">
              <span className="text-14 font-medium">{template.name}</span>
              <span className="text-13 text-secondary">
                {template.title || "No title"} · {template.priority} priority
                {template.label_ids.length > 0
                  ? ` · ${template.label_ids.length} ${template.label_ids.length === 1 ? "label" : "labels"}`
                  : ""}
              </span>
            </div>
            <Button variant="secondary" size="lg" onClick={() => use(template)}>
              New work item
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => setEditing({ ...template, text: toText(template.description_html) })}
            >
              Edit
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                if (window.confirm(`Delete the template "${template.name}"? Work items made from it stay.`))
                  void send(`${base}/${template.id}`, "DELETE");
              }}
            >
              Delete
            </Button>
          </li>
        ))}
      </ul>
      {editing && (
        <div className="flex flex-col gap-3 rounded-xl border border-subtle bg-layer-2 p-4">
          <input
            value={editing.name}
            onChange={(event) => setEditing({ ...editing, name: event.target.value })}
            placeholder="Template name, e.g. Bug report"
            aria-label="Template name"
            className="rounded-md border border-subtle bg-layer-1 px-3 py-2 text-13 text-primary placeholder:text-placeholder"
          />
          <input
            value={editing.title}
            onChange={(event) => setEditing({ ...editing, title: event.target.value })}
            placeholder="Work item title it starts with, e.g. Bug: "
            aria-label="Work item title"
            className="rounded-md border border-subtle bg-layer-1 px-3 py-2 text-13 text-primary placeholder:text-placeholder"
          />
          <textarea
            value={editing.text}
            onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            placeholder={"Description it starts with, e.g.\nSteps to reproduce:\nExpected:\nActual:"}
            aria-label="Description"
            rows={5}
            className="rounded-md border border-subtle bg-layer-1 px-3 py-2 text-13 text-primary placeholder:text-placeholder"
          />
          <label className="flex items-center gap-2 text-12 text-secondary">
            Priority
            <select
              value={editing.priority}
              onChange={(event) => setEditing({ ...editing, priority: event.target.value as TPriority })}
              className="rounded-md border border-subtle bg-layer-1 px-2 py-1 text-13 text-primary"
            >
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </label>
          {labels.length > 0 && (
            <fieldset className="flex flex-wrap gap-3">
              <legend className="mb-1 text-12 text-secondary">Labels</legend>
              {labels.map((label) => (
                <label key={label.id} className="flex items-center gap-1.5 text-13">
                  <input
                    type="checkbox"
                    checked={editing.label_ids.includes(label.id)}
                    onChange={(event) =>
                      setEditing({
                        ...editing,
                        label_ids: event.target.checked
                          ? [...editing.label_ids, label.id]
                          : editing.label_ids.filter((id) => id !== label.id),
                      })
                    }
                  />
                  {label.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex gap-2">
            <Button variant="primary" size="lg" onClick={() => void save()} disabled={!editing.name.trim()}>
              Save template
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});
