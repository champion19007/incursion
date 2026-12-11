/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { Archive, FileText, Folder, Home, Library, Target } from "lucide-react";
import { SIDEBAR_SECTION_LABEL, SidebarNavItem } from "@/components/sidebar/sidebar-navigation";
import { useProject } from "@/hooks/store/use-project";
import { NewDocMenu } from "./new-doc-menu";
import { docHref, useWorkspaceDocs } from "./use-workspace-docs";

function Row({ href, icon, label, active }: { href: string; icon: ReactNode; label: string; active: boolean }) {
  return (
    <Link href={href}>
      <SidebarNavItem isActive={active}>
        <div className="flex min-w-0 items-center gap-1.5 py-[1px]">
          <span className="flex-shrink-0 text-tertiary [&>svg]:size-4">{icon}</span>
          <p className="truncate text-13 leading-5 font-medium">{label}</p>
        </div>
      </SidebarNavItem>
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className={`${SIDEBAR_SECTION_LABEL} px-2 pb-1`}>{title}</p>
      {children}
    </div>
  );
}

/** The Docs panel beside the rail: Home, Library, Archive, then Goals & ideas and each project's pages. */
export const DocsSidebar = observer(function DocsSidebar() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const { joinedProjectIds, getProjectById } = useProject();
  const { data: docs } = useWorkspaceDocs(slug);
  const projects = joinedProjectIds.map((id) => getProjectById(id)).filter((project) => project !== undefined);
  const favorites = (docs ?? []).filter((doc) => doc.is_favorite && !doc.archived_at);
  const library = `/${slug}/docs/library`;

  return (
    <>
      <NewDocMenu workspaceSlug={slug} />
      <div className="flex flex-col gap-0.5">
        <Row href={`/${slug}/docs`} icon={<Home />} label="Home" active={/\/docs\/?$/.test(pathname)} />
        <Row
          href={library}
          icon={<Library />}
          label="Library"
          active={pathname.startsWith(library) && tab !== "archived"}
        />
        <Row
          href={`${library}?tab=archived`}
          icon={<Archive />}
          label="Archive"
          active={pathname.startsWith(library) && tab === "archived"}
        />
      </div>
      {favorites.length > 0 && (
        <Section title="Favorites">
          {favorites.map((doc) => (
            <Row
              key={doc.id}
              href={docHref(slug, doc)}
              icon={<FileText />}
              label={doc.name || "Untitled"}
              active={pathname.includes(`/pages/${doc.id}`)}
            />
          ))}
        </Section>
      )}
      <Section title="Goals & ideas">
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
        {!projects.some((project) => project.planning_view) && (
          <p className="px-2 text-12 text-tertiary">Turn on Goals &amp; ideas in a project&apos;s Features.</p>
        )}
      </Section>
      <Section title="Collections">
        {projects
          .filter((project) => project.page_view)
          .map((project) => (
            <Row
              key={project.id}
              href={`/${slug}/projects/${project.id}/pages`}
              icon={<Folder />}
              label={project.name}
              active={pathname.includes(`/projects/${project.id}/pages`)}
            />
          ))}
      </Section>
    </>
  );
});
