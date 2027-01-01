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
  Check,
  ChevronDown,
  Coffee,
  FilePlus2,
  FileText,
  Flag,
  Folder,
  Goal,
  Lightbulb,
  ListChecks,
  Rocket,
  Scale,
  Users,
  Wrench,
} from "lucide-react";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { CustomMenu } from "@incursion/ui";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { pageTemplates, renderPageTemplate } from "@/helpers/page-templates";
import type { PageTemplate } from "@/helpers/page-templates";
import { docHref, pageService, useNewDocPlaces } from "./use-workspace-docs";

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

/** Makes a doc, from a template or blank, as standalone ("None") by default or in a chosen collection, and opens it. */
function useCreateDoc(workspaceSlug: string) {
  const navigate = useNavigate();
  const { canWrite, collections } = useNewDocPlaces();
  const [chosen, setChosen] = useState("");
  const projectId = collections.some((project) => project?.id === chosen) ? chosen : "";
  const [creating, setCreating] = useState<string | null>(null);

  const create = async (template: PageTemplate | null) => {
    setCreating(template?.id ?? "blank");
    try {
      const payload: Record<string, unknown> = { name: template?.name ?? "", access: 0 };
      if (template) {
        const { convertBinaryDataToBase64String, getBinaryDataFromDocumentEditorHTMLString } =
          await import("@incursion/editor");
        const html = renderPageTemplate(template);
        payload.description_html = html;
        payload.description_binary = convertBinaryDataToBase64String(
          getBinaryDataFromDocumentEditorHTMLString(html, template.name)
        );
      }
      const page = await pageService.create(workspaceSlug, projectId, payload);
      // The Docs panel, Home and Library list docs from this cache; show the new one there too.
      void mutate(["workspace-docs", workspaceSlug]);
      void navigate(docHref(workspaceSlug, { id: page.id, project_ids: projectId ? [projectId] : [] }));
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Doc not created", message: String((error as Error).message ?? "") });
      setCreating(null);
    }
  };
  return { canWrite, collections, projectId, setChosen, creating, create };
}

/** "Create in [None (Standalone) | collection]": where the next new doc goes. */
function CollectionPicker({ create }: { create: ReturnType<typeof useCreateDoc> }) {
  const activeProject = create.collections.find((project) => project?.id === create.projectId);
  return (
    <div className="flex items-center gap-2 text-13 text-secondary">
      <span>Create in</span>
      <CustomMenu
        placement="bottom-start"
        maxHeight="lg"
        closeOnSelect
        customButton={
          <span
            aria-label="Create in"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-13 font-medium text-primary hover:bg-layer-1"
          >
            {activeProject ? (
              <Folder className="size-3.5 text-tertiary" />
            ) : (
              <FileText className="size-3.5 text-tertiary" />
            )}
            <span className="max-w-44 truncate">{activeProject ? activeProject.name : "None (Standalone)"}</span>
            <ChevronDown className="size-3.5 text-tertiary" />
          </span>
        }
      >
        <CustomMenu.MenuItem onClick={() => create.setChosen("")}>
          <span className="flex items-center justify-between gap-4">
            <span>None (Standalone)</span>
            {!create.projectId && <Check className="size-3.5" />}
          </span>
        </CustomMenu.MenuItem>
        {create.collections.map((project) => (
          <CustomMenu.MenuItem key={project!.id} onClick={() => create.setChosen(project!.id)}>
            <span className="flex items-center justify-between gap-4">
              <span className="truncate">{project!.name}</span>
              {project!.id === create.projectId && <Check className="size-3.5 shrink-0" />}
            </span>
          </CustomMenu.MenuItem>
        ))}
      </CustomMenu>
    </div>
  );
}

/** "Start a new doc": Blank doc and every template in one scrolling row, as on Docs > Home. */
export const TemplateStrip = observer(function TemplateStrip({ workspaceSlug }: { workspaceSlug: string }) {
  const creator = useCreateDoc(workspaceSlug);
  const { creating, create } = creator;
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

/** Docs > Templates: starter docs for the team. Defaults to Standalone; pick a collection or change it while writing. */
export const DocsTemplates = observer(function DocsTemplates({ workspaceSlug }: { workspaceSlug: string }) {
  const creator = useCreateDoc(workspaceSlug);
  const { creating, create } = creator;

  const card =
    "flex min-h-24 items-start gap-3 rounded-md border border-subtle bg-surface-1 p-4 text-left transition-colors hover:border-strong hover:bg-layer-1 disabled:opacity-60";

  if (!creator.canWrite) return <NotAuthorizedView />;
  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-20 font-semibold text-primary">Doc templates</h1>
          <p className="mt-1 text-13 text-secondary">
            Starter docs for your team, with headings and prompts to fill in.
          </p>
        </div>
        <CollectionPicker create={creator} />
      </div>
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
    </div>
  );
});
