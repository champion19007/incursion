/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ComponentType } from "react";
import { observer } from "mobx-react";
import { mutate } from "swr";
import { useNavigate } from "react-router";
import {
  AlertTriangle,
  BriefcaseBusiness,
  CalendarCheck,
  Coffee,
  FilePlus2,
  FileText,
  Flag,
  Goal,
  Lightbulb,
  ListChecks,
  Rocket,
  Scale,
  Users,
  Wrench,
} from "lucide-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { pageTemplates, renderPageTemplate } from "@/helpers/page-templates";
import type { PageTemplate } from "@/helpers/page-templates";
import { useProject } from "@/hooks/store/use-project";
import { docHref, pageService } from "./use-workspace-docs";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  prd: FileText,
  "tech-design": Wrench,
  "one-on-one": Users,
  "decision-log": Scale,
  "sprint-planning": CalendarCheck,
  "project-kickoff": Rocket,
  "project-brief": BriefcaseBusiness,
  standup: Coffee,
  retrospective: ListChecks,
  mvp: Lightbulb,
  okrs: Goal,
  postmortem: AlertTriangle,
  "risk-review": Flag,
};

/** The collection new docs go to, kept per browser and workspace so Home and Templates agree. */
const collectionKey = (slug: string) => `qwertyqas:new-doc-collection:${slug}`;
const readCollection = (slug: string) => {
  try {
    return globalThis.localStorage?.getItem(collectionKey(slug)) ?? "";
  } catch {
    return "";
  }
};

/** Makes a doc, from a template or blank, in the chosen collection (the last one used, else the first) and opens it. */
function useCreateDoc(workspaceSlug: string) {
  const navigate = useNavigate();
  const { joinedProjectIds, getProjectById } = useProject();
  const collections = joinedProjectIds.map((id) => getProjectById(id)).filter((project) => project?.page_view);
  const [chosen, setChosenState] = useState(() => readCollection(workspaceSlug));
  const setChosen = (id: string) => {
    setChosenState(id);
    try {
      globalThis.localStorage?.setItem(collectionKey(workspaceSlug), id);
    } catch {
      // Storage blocked: the choice holds until the page reloads.
    }
  };
  // A remembered collection you have since left, or whose Pages were turned off, falls back to the first.
  const projectId = collections.some((project) => project?.id === chosen) ? chosen : (collections[0]?.id ?? "");
  const [creating, setCreating] = useState<string | null>(null);

  const create = async (template: PageTemplate | null) => {
    if (!projectId) return;
    setCreating(template?.id ?? "blank");
    try {
      const payload: Record<string, unknown> = { name: template?.name ?? "", access: 0 };
      if (template) {
        const { convertBinaryDataToBase64String, getBinaryDataFromDocumentEditorHTMLString } =
          await import("@plane/editor");
        const html = renderPageTemplate(template);
        payload.description_html = html;
        payload.description_binary = convertBinaryDataToBase64String(
          getBinaryDataFromDocumentEditorHTMLString(html, template.name)
        );
      }
      const page = await pageService.create(workspaceSlug, projectId, payload);
      // The Docs panel, Home and Library list docs from this cache; show the new one there too.
      void mutate(["workspace-docs", workspaceSlug]);
      void navigate(docHref(workspaceSlug, { id: page.id, project_ids: [projectId] }));
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Doc not created", message: String((error as Error).message ?? "") });
      setCreating(null);
    }
  };
  return { collections, projectId, setChosen, creating, create };
}

/** "Create in [collection]": where the next new doc goes. */
function CollectionPicker({ create }: { create: ReturnType<typeof useCreateDoc> }) {
  return (
    <label className="flex items-center gap-2 text-13 text-secondary">
      Create in
      <select
        value={create.projectId}
        onChange={(event) => create.setChosen(event.target.value)}
        className="h-8 rounded-md border border-subtle bg-surface-1 px-2 text-13 text-primary"
      >
        {create.collections.map((project) => (
          <option key={project!.id} value={project!.id}>
            {project!.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "Start a new doc": Blank doc and every template in one scrolling row, as on Docs > Home. */
export const TemplateStrip = observer(function TemplateStrip({ workspaceSlug }: { workspaceSlug: string }) {
  const creator = useCreateDoc(workspaceSlug);
  const { collections, creating, create } = creator;
  if (collections.length === 0) return null;
  const tile =
    "flex h-16 w-52 shrink-0 items-center gap-3 rounded-md border border-subtle bg-surface-1 px-3 text-left text-13 font-medium text-primary transition-colors hover:border-strong hover:bg-layer-1 disabled:opacity-60";
  return (
    <div className="flex flex-col gap-2">
      <CollectionPicker create={creator} />
      <div className="flex gap-3 overflow-x-auto pb-2">
        <button type="button" disabled={creating !== null} onClick={() => void create(null)} className={tile}>
          <FilePlus2 className="size-5 shrink-0 text-accent-primary" />
          {creating === "blank" ? "Creating…" : "Blank doc"}
        </button>
        {pageTemplates.map((template) => {
          const Icon = ICONS[template.id] ?? FileText;
          return (
            <button
              key={template.id}
              type="button"
              disabled={creating !== null}
              onClick={() => void create(template)}
              title={template.purpose}
              className={tile}
            >
              <Icon className="size-5 shrink-0 text-accent-primary" />
              <span className="line-clamp-2">{creating === template.id ? "Creating…" : template.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** Docs > Templates: starter docs for the team. One click makes the doc in the chosen collection and opens it. */
export const DocsTemplates = observer(function DocsTemplates({ workspaceSlug }: { workspaceSlug: string }) {
  const creator = useCreateDoc(workspaceSlug);
  const { collections, creating, create } = creator;

  const card =
    "flex min-h-24 items-start gap-3 rounded-md border border-subtle bg-surface-1 p-4 text-left transition-colors hover:border-strong hover:bg-layer-1 disabled:opacity-60";

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-20 font-semibold text-primary">Doc templates</h1>
          <p className="mt-1 text-13 text-secondary">
            Starter docs for your team, with headings and prompts to fill in.
          </p>
        </div>
        {collections.length > 0 && <CollectionPicker create={creator} />}
      </div>
      {collections.length === 0 ? (
        <p className="rounded-md border border-dashed border-subtle p-6 text-center text-13 text-tertiary">
          Turn on Pages in a project&apos;s Features to create docs from templates.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {pageTemplates.map((template) => {
            const Icon = ICONS[template.id] ?? FileText;
            return (
              <button
                key={template.id}
                type="button"
                disabled={creating !== null}
                onClick={() => void create(template)}
                className={card}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-accent-subtle text-accent-primary">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-13 font-medium text-primary">
                    {creating === template.id ? "Creating…" : template.name}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-12 text-secondary">{template.purpose}</span>
                </span>
              </button>
            );
          })}
          <button type="button" disabled={creating !== null} onClick={() => void create(null)} className={card}>
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-layer-1 text-secondary">
              <FilePlus2 className="size-4" />
            </span>
            <span className="self-center text-13 font-medium text-primary">
              {creating === "blank" ? "Creating…" : "Blank doc"}
            </span>
          </button>
        </div>
      )}
    </div>
  );
});
