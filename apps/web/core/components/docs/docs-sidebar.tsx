/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  Home,
  LayoutTemplate,
  Library,
  Plus,
  Target,
} from "lucide-react";
import useSWR from "swr";
import { docApi } from "@/components/pages/navigation-pane/tab-panels/doc-extras";
import type { TPage } from "@plane/types";
import { cn } from "@plane/utils";
import { SIDEBAR_SECTION_LABEL, SidebarNavItem } from "@/components/sidebar/sidebar-navigation";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { collectionsOf, docsForTab } from "./docs-data";
import { NewDocMenu } from "./new-doc-menu";
import { collectionHref, docHref, useWorkspaceDocs } from "./use-workspace-docs";

function Row({ href, icon, label, active }: { href: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link href={href} className="min-w-0 flex-1">
      <SidebarNavItem isActive={active}>
        <div className="flex min-w-0 items-center gap-1.5 py-[1px]">
          <span className="flex-shrink-0 text-tertiary [&>svg]:size-4">{icon}</span>
          <p className="truncate text-13 leading-5 font-medium">{label}</p>
        </div>
      </SidebarNavItem>
    </Link>
  );
}

/** A sidebar section that folds away, with optional header actions and a line for when it is empty. */
function Section({
  title,
  actions,
  empty,
  children,
}: {
  title: string;
  actions?: ReactNode;
  empty?: string;
  children: ReactNode[];
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="group flex items-center gap-1 px-2 pb-1">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={`${SIDEBAR_SECTION_LABEL} flex flex-1 items-center justify-between text-left`}
          aria-expanded={open}
        >
          {title}
          <ChevronDown className={cn("size-3.5 transition-transform", { "-rotate-90": !open })} />
        </button>
        {actions && <span className="flex items-center gap-1 text-tertiary">{actions}</span>}
      </div>
      {open &&
        (children.length > 0 ? children : <p className="px-2 py-1 text-center text-12 text-tertiary">{empty}</p>)}
    </div>
  );
}

/** One collection (a project's pages) in the tree: its row, then its pages when unfolded. */
function CollectionNode({ slug, id, name, pages }: { slug: string; id: string; name: string; pages: TPage[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(
    pathname.includes(`/projects/${id}/`) || pathname.includes(`/docs/collections/${id}`)
  );
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex size-5 flex-shrink-0 items-center justify-center rounded text-tertiary hover:bg-layer-transparent-hover"
          aria-label={open ? `Fold ${name}` : `Unfold ${name}`}
        >
          <ChevronRight className={cn("size-3.5 transition-transform", { "rotate-90": open })} />
        </button>
        <Row
          href={collectionHref(slug, id)}
          icon={<Folder />}
          label={name}
          active={pathname.includes(`/docs/collections/${id}`)}
        />
      </div>
      {open && (
        <div className="ml-4 flex flex-col gap-0.5 border-l border-subtle pl-1">
          {pages.map((doc) => (
            <Row
              key={doc.id}
              href={docHref(slug, doc)}
              icon={<FileText />}
              label={doc.name || "Untitled"}
              active={pathname.includes(`/pages/${doc.id}`)}
            />
          ))}
          {pages.length === 0 && <p className="px-2 py-1 text-12 text-tertiary">No pages yet</p>}
        </div>
      )}
    </div>
  );
}

/** The Docs panel beside the rail: Home, Library, Templates, then Collections, Following, Shared, Private, Archives and Goals & ideas. */
export const DocsSidebar = observer(function DocsSidebar() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname();
  const { data: me } = useUser();
  const { toggleCreateProjectModal } = useCommandPalette();
  const { joinedProjectIds, getProjectById } = useProject();
  const { data } = useWorkspaceDocs(slug);
  const docs = data ?? [];
  const projects = joinedProjectIds.map((id) => getProjectById(id)).filter((project) => project !== undefined);
  const collections = collectionsOf(
    projects.filter((project) => project.page_view).map((project) => project.id),
    docs
  );
  const library = `/${slug}/docs/library`;
  const templates = `/${slug}/docs/templates`;
  const { data: followed } = useSWR(
    slug ? ["followed-pages", slug] : null,
    async () =>
      ((await docApi(`/api/workspaces/${encodeURIComponent(slug)}/followed-pages`)) as { page_ids: string[] }).page_ids
  );
  const followedDocs = (followed ?? [])
    .map((id) => docs.find((doc) => doc.id === id))
    .filter((doc): doc is TPage => doc !== undefined);
  const pageRows = (pages: TPage[]) =>
    pages.map((doc) => (
      <Row
        key={doc.id}
        href={docHref(slug, doc)}
        icon={<FileText />}
        label={doc.name || "Untitled"}
        active={pathname.includes(`/pages/${doc.id}`)}
      />
    ));

  return (
    <>
      <NewDocMenu workspaceSlug={slug} />
      <div className="flex flex-col gap-0.5">
        <Row href={`/${slug}/docs`} icon={<Home />} label="Home" active={/\/docs\/?$/.test(pathname)} />
        <Row href={library} icon={<Library />} label="Library" active={pathname.startsWith(library)} />
        <Row href={templates} icon={<LayoutTemplate />} label="Templates" active={pathname.startsWith(templates)} />
      </div>
      <Section
        title="Collections"
        empty="Turn on Pages in a project to get a collection."
        actions={
          <>
            <Link href={library} aria-label="Library" title="Library" className="hover:text-primary">
              <Library className="size-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => toggleCreateProjectModal(true)}
              aria-label="Create collection"
              title="Create collection (a new project)"
              className="hover:text-primary"
            >
              <Plus className="size-3.5" />
            </button>
          </>
        }
      >
        {collections.map((collection) => (
          <CollectionNode
            key={collection.id}
            slug={slug}
            id={collection.id}
            name={getProjectById(collection.id)?.name ?? "Project"}
            pages={collection.pages}
          />
        ))}
      </Section>
      <Section title="Following" empty="Follow a doc from its header to keep it here.">
        {followedDocs.map((doc) => (
          <Row
            key={doc.id}
            href={docHref(slug, doc)}
            icon={<Bell />}
            label={doc.name || "Untitled"}
            active={pathname.includes(`/pages/${doc.id}`)}
          />
        ))}
      </Section>
      <Section title="Shared" empty="No shared pages">
        {pageRows(docsForTab(docs, "shared", me?.id))}
      </Section>
      <Section title="Private" empty="No private pages">
        {pageRows(docsForTab(docs, "private", me?.id))}
      </Section>
      <Section title="Archives" empty="No archived pages">
        {pageRows(docsForTab(docs, "archived", me?.id))}
      </Section>
      <Section title="Goals & ideas" empty="Turn on Goals & ideas in a project's Features.">
        {projects
          .filter((project) => project.planning_view)
          .map((project) => (
            <Row
              key={project.id}
              href={`/${slug}/projects/${project.id}/planning`}
              icon={<Target />}
              label={project.name}
              active={pathname.includes(`/projects/${project.id}/planning`)}
            />
          ))}
      </Section>
    </>
  );
});
