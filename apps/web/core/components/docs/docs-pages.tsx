/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import { mutate as refresh } from "swr";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Folder,
  Globe2,
  Link2,
  Lock,
  Plus,
  Search,
  Star,
  Users,
} from "lucide-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TPage } from "@plane/types";
import { Avatar, CustomMenu } from "@plane/ui";
import { calculateTimeAgo, cn, copyUrlToClipboard, getFileURL } from "@plane/utils";
import { StickiesWidget } from "@/components/stickies/widget";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { useCurrentTime } from "@/hooks/use-current-time";
import { getLocalClockParts } from "@/helpers/local-clock";
import { useTranslation } from "@plane/i18n";
import type { TCollection, TDocsTab } from "./docs-data";
import { DOCS_TABS, collectionsOf, docsForTab, docsTabOf, updatedAt } from "./docs-data";
import { NewDocMenu } from "./new-doc-menu";
import { collectionHref, docHref, pageService, useWorkspaceDocs } from "./use-workspace-docs";

const PUBLIC_PROJECT = 2;
const TAB_ICONS: Record<TDocsTab, ReactNode> = {
  collections: <Folder />,
  recent: <Clock />,
  favorites: <Star />,
  shared: <Users />,
  private: <Lock />,
  archived: null,
};

const docName = (doc: TPage) => doc.name || "Untitled";
// oxlint-disable-next-line unicorn/no-array-sort -- sorts a copy; toSorted is not available in this target
const sortedBy = <T,>(items: T[], compare: (a: T, b: T) => number) => [...items].sort(compare);

const timeAgo = (time: number | string | Date | null | undefined) => (time ? calculateTimeAgo(new Date(time)) : "-");

async function copyLink(path: string) {
  await copyUrlToClipboard(path);
  setToast({ type: TOAST_TYPE.SUCCESS, title: "Link copied" });
}

function Owner({ userId }: { userId: string | null | undefined }) {
  const {
    workspace: { getWorkspaceMemberDetails },
  } = useMember();
  const member = getWorkspaceMemberDetails(userId ?? "")?.member;
  if (!member) return <span className="text-tertiary">-</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Avatar src={getFileURL(member.avatar_url)} name={member.display_name} size="sm" />
      <span className="truncate">{member.display_name}</span>
    </span>
  );
}

/** The ··· menu on a page row: open it in a new tab, copy its link, star it. */
const PageMenu = observer(function PageMenu({ slug, doc }: { slug: string; doc: TPage }) {
  const { mutate } = useWorkspaceDocs(slug);
  const href = docHref(slug, doc);
  const projectId = doc.project_ids?.[0] ?? "";
  const toggleFavorite = async () => {
    if (doc.is_favorite) await pageService.removeFromFavorites(slug, projectId, doc.id ?? "");
    else await pageService.addToFavorites(slug, projectId, doc.id ?? "");
    await mutate();
  };
  return (
    <CustomMenu ellipsis placement="bottom-end" closeOnSelect>
      <CustomMenu.MenuItem onClick={() => window.open(href, "_blank", "noopener")}>
        <span className="flex items-center gap-2">
          <ExternalLink className="size-3.5" /> Open in new tab
        </span>
      </CustomMenu.MenuItem>
      <CustomMenu.MenuItem onClick={() => void copyLink(href)}>
        <span className="flex items-center gap-2">
          <Link2 className="size-3.5" /> Copy link
        </span>
      </CustomMenu.MenuItem>
      <CustomMenu.MenuItem onClick={() => void toggleFavorite()}>
        <span className="flex items-center gap-2">
          <Star className="size-3.5" /> {doc.is_favorite ? "Remove from favorites" : "Add to favorites"}
        </span>
      </CustomMenu.MenuItem>
    </CustomMenu>
  );
});

function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <table className="w-full table-fixed text-left text-13">
      <thead className="text-12 text-tertiary">
        <tr className="border-b border-subtle">
          {heads.map((head, index) => (
            <th key={head} className={cn("py-2 font-medium", { "w-[40%]": index === 0 })}>
              {head}
            </th>
          ))}
          <th className="w-10" />
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Access({ isPrivate, publicLabel }: { isPrivate: boolean; publicLabel: string }) {
  return (
    <span className="flex items-center gap-1 text-secondary">
      {isPrivate ? <Lock className="size-3.5" /> : <Globe2 className="size-3.5" />}
      {isPrivate ? "Private" : publicLabel}
    </span>
  );
}

function PageRow({ slug, doc, showCollection }: { slug: string; doc: TPage; showCollection: boolean }) {
  const { getProjectById } = useProject();
  return (
    <tr className="border-b border-subtle hover:bg-layer-transparent-hover">
      <td className="py-2">
        <Link to={docHref(slug, doc)} className="flex min-w-0 items-center gap-2 font-medium text-primary">
          <FileText className="size-4 flex-shrink-0 text-tertiary" />
          <span className="truncate">{doc.name || "Untitled"}</span>
        </Link>
      </td>
      {showCollection && (
        <td className="truncate py-2 text-secondary">{getProjectById(doc.project_ids?.[0])?.name ?? "-"}</td>
      )}
      <td className="py-2 text-secondary">
        <Owner userId={doc.owned_by} />
      </td>
      <td className="py-2">
        <Access isPrivate={doc.access === 1} publicLabel="Collection" />
      </td>
      <td className="py-2 text-tertiary">{timeAgo(doc.updated_at)}</td>
      <td className="py-2 text-right">
        <PageMenu slug={slug} doc={doc} />
      </td>
    </tr>
  );
}

const CollectionRow = observer(function CollectionRow({ slug, collection }: { slug: string; collection: TCollection }) {
  const { getProjectById } = useProject();
  const [open, setOpen] = useState(false);
  const project = getProjectById(collection.id);
  const href = collectionHref(slug, collection.id);
  const lead = typeof project?.project_lead === "string" ? project.project_lead : project?.project_lead?.id;
  return (
    <>
      <tr className="border-b border-subtle hover:bg-layer-transparent-hover">
        <td className="py-2">
          <span className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-label={open ? "Hide pages" : "Show pages"}
              className="flex size-5 flex-shrink-0 items-center justify-center rounded text-tertiary hover:bg-layer-transparent-hover"
            >
              <ChevronRight className={cn("size-3.5 transition-transform", { "rotate-90": open })} />
            </button>
            <Link to={href} className="flex min-w-0 items-center gap-2 font-medium text-primary">
              <Folder className="size-4 flex-shrink-0 text-tertiary" />
              <span className="truncate">{project?.name ?? "Project"}</span>
            </Link>
          </span>
        </td>
        <td className="py-2 text-secondary">
          <Owner userId={lead ?? project?.created_by} />
        </td>
        <td className="py-2 text-secondary">{collection.pages.length}</td>
        <td className="py-2">
          <Access isPrivate={project?.network !== PUBLIC_PROJECT} publicLabel="Workspace" />
        </td>
        <td className="py-2 text-tertiary">{timeAgo(collection.lastActivity)}</td>
        <td className="py-2 text-right">
          <CustomMenu ellipsis placement="bottom-end" closeOnSelect>
            <CustomMenu.MenuItem onClick={() => window.open(href, "_blank", "noopener")}>
              <span className="flex items-center gap-2">
                <ExternalLink className="size-3.5" /> Open in new tab
              </span>
            </CustomMenu.MenuItem>
            <CustomMenu.MenuItem onClick={() => void copyLink(href)}>
              <span className="flex items-center gap-2">
                <Link2 className="size-3.5" /> Copy link
              </span>
            </CustomMenu.MenuItem>
          </CustomMenu>
        </td>
      </tr>
      {open &&
        collection.pages.map((doc) => (
          <tr key={doc.id} className="border-b border-subtle hover:bg-layer-transparent-hover">
            <td className="py-1.5 pl-12" colSpan={6}>
              <Link
                to={docHref(slug, doc)}
                className="flex min-w-0 items-center gap-2 text-secondary hover:text-primary"
              >
                <FileText className="size-3.5 flex-shrink-0 text-tertiary" />
                <span className="truncate">{doc.name || "Untitled"}</span>
              </Link>
            </td>
          </tr>
        ))}
    </>
  );
});

function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-subtle py-14 text-center">
      <FileText className="size-8 text-placeholder" />
      <p className="text-13 text-tertiary">{text}</p>
      {action}
    </div>
  );
}

/** Docs > Home: a greeting, the docs you touched last, and your stickies. */
export const DocsHome = observer(function DocsHome({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: docs, isLoading } = useWorkspaceDocs(workspaceSlug);
  const { data: me } = useUser();
  const { getProjectById } = useProject();
  const { currentTime } = useCurrentTime();
  const { t } = useTranslation();
  const { greeting } = getLocalClockParts(currentTime);
  const recent = docsForTab(docs ?? [], "recent", me?.id).slice(0, 8);

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col gap-8 overflow-y-auto px-6 py-10">
      <div className="text-center">
        <h1 className="text-20 font-semibold text-primary">
          <span className="capitalize">{t(greeting)}</span>, {me?.first_name || me?.display_name}
        </h1>
        <p className="mt-1 text-14 text-tertiary">
          {currentTime.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}{" "}
          {currentTime.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
        </p>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="text-14 font-semibold text-tertiary">Recents</h2>
        {!isLoading && recent.length === 0 && (
          <Empty
            text="No docs yet. Write the first one in any collection."
            action={<NewDocMenu workspaceSlug={workspaceSlug} />}
          />
        )}
        <div className="flex flex-col">
          {recent.map((doc) => (
            <Link
              key={doc.id}
              to={docHref(workspaceSlug, doc)}
              className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-layer-transparent-hover"
            >
              <FileText className="size-4 flex-shrink-0 text-tertiary" />
              <span className="truncate text-14 font-medium text-primary">{doc.name || "Untitled"}</span>
              <span className="flex-shrink-0 text-12 text-tertiary">{timeAgo(doc.updated_at)}</span>
              <span className="ml-auto flex-shrink-0 truncate text-12 text-tertiary">
                {getProjectById(doc.project_ids?.[0])?.name}
              </span>
            </Link>
          ))}
        </div>
      </section>
      <section className="border-t border-subtle pt-6">
        <StickiesWidget />
      </section>
    </div>
  );
});

/** Docs > Library: collections (projects) and every doc, in tabs, with search and sort. */
export const DocsLibrary = observer(function DocsLibrary({ workspaceSlug }: { workspaceSlug: string }) {
  const [params, setParams] = useSearchParams();
  const tab = docsTabOf(params.get("tab"));
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"activity" | "name">("activity");
  const { data: docs, isLoading } = useWorkspaceDocs(workspaceSlug);
  const { data: me } = useUser();
  const { joinedProjectIds, getProjectById } = useProject();
  const { toggleCreateProjectModal } = useCommandPalette();
  const needle = query.trim().toLowerCase();
  const projectName = (id: string) => getProjectById(id)?.name ?? "";

  const shown = sortedBy(
    docsForTab(docs ?? [], tab, me?.id).filter((doc) => docName(doc).toLowerCase().includes(needle)),
    sortBy === "name" ? (a, b) => docName(a).localeCompare(docName(b)) : (a, b) => updatedAt(b) - updatedAt(a)
  );
  const collections = sortedBy(
    collectionsOf(
      joinedProjectIds.filter((id) => getProjectById(id)?.page_view),
      docs ?? []
    ).filter((collection) => projectName(collection.id).toLowerCase().includes(needle)),
    sortBy === "name"
      ? (a, b) => projectName(a.id).localeCompare(projectName(b.id))
      : (a, b) => b.lastActivity - a.lastActivity
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto px-6 py-8">
      <h1 className="text-24 font-semibold text-primary">Library</h1>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle">
        <div className="flex flex-wrap gap-1">
          {DOCS_TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setParams(item.key === "collections" ? {} : { tab: item.key })}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-13 font-medium [&>svg]:size-3.5",
                {
                  "border-accent-strong text-primary": tab === item.key,
                  "border-transparent text-tertiary hover:text-secondary": tab !== item.key,
                }
              )}
            >
              {TAB_ICONS[item.key]}
              {item.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 pb-2">
          <label className="flex h-7 items-center gap-1.5 rounded-md border border-subtle px-2 text-13">
            <Search className="size-3.5 text-tertiary" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search the library"
              className="w-32 bg-transparent outline-none placeholder:text-placeholder"
            />
          </label>
          <select
            value={sortBy}
            onChange={(event) => setSortBy(event.target.value as "activity" | "name")}
            aria-label="Sort by"
            className="h-7 rounded-md border border-subtle bg-transparent px-2 text-13 text-secondary"
          >
            <option value="activity">Sort by: Last activity</option>
            <option value="name">Sort by: Name</option>
          </select>
          <button
            type="button"
            onClick={() => toggleCreateProjectModal(true)}
            title="A collection is a project: its pages are the collection's pages."
            className="flex h-7 items-center gap-1 rounded-md bg-accent-primary px-2.5 text-13 font-medium text-on-color"
          >
            <Plus className="size-3.5" /> New collection
          </button>
        </div>
      </div>
      {tab === "collections" ? (
        !isLoading && collections.length === 0 ? (
          <Empty text="No collections yet. Turn on Pages in a project to make it one." />
        ) : (
          <Table heads={["Collection", "Owner", "Pages", "Access", "Last activity"]}>
            {collections.map((collection) => (
              <CollectionRow key={collection.id} slug={workspaceSlug} collection={collection} />
            ))}
          </Table>
        )
      ) : !isLoading && shown.length === 0 ? (
        <Empty text={needle ? "No docs match your search." : "No docs here yet."} />
      ) : (
        <Table heads={["Name", "Collection", "Owner", "Access", "Last activity"]}>
          {shown.map((doc) => (
            <PageRow key={doc.id} slug={workspaceSlug} doc={doc} showCollection />
          ))}
        </Table>
      )}
    </div>
  );
});

/** Docs > a collection: one project's pages, with Add page. */
export const DocsCollection = observer(function DocsCollection({
  workspaceSlug,
  projectId,
}: {
  workspaceSlug: string;
  projectId: string;
}) {
  const navigate = useNavigate();
  const { data: docs, isLoading } = useWorkspaceDocs(workspaceSlug);
  const { getProjectById } = useProject();
  const project = getProjectById(projectId);
  const [collection] = collectionsOf([projectId], docs ?? []);
  const isPublic = project?.network === PUBLIC_PROJECT;
  const addPage = async () => {
    const page = await pageService.create(workspaceSlug, projectId, { name: "", access: 0 });
    void refresh(["workspace-docs", workspaceSlug]);
    void navigate(docHref(workspaceSlug, { id: page.id, project_ids: [projectId] }));
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-5 overflow-y-auto px-6 py-8">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-md bg-layer-1 text-tertiary">
              <Folder className="size-5" />
            </span>
            <h1 className="truncate text-24 font-semibold text-primary">{project?.name ?? "Collection"}</h1>
            <span className="flex items-center gap-1 rounded-sm bg-layer-1 px-1.5 py-0.5 text-12 text-secondary">
              {isPublic ? <Globe2 className="size-3" /> : <Lock className="size-3" />}
              {isPublic ? "Public" : "Private"}
            </span>
          </div>
          <p className="mt-2 text-13 text-secondary">
            {project?.description ||
              `The pages of the ${project?.name ?? ""} project. ${
                isPublic ? "Everyone in this workspace can see them." : "Only the project's members can see them."
              }`}
          </p>
        </div>
        {project?.page_view && (
          <button
            type="button"
            onClick={() => void addPage()}
            className="flex h-8 flex-shrink-0 items-center gap-1 rounded-md bg-accent-primary px-3 text-13 font-medium text-on-color"
          >
            <Plus className="size-4" /> Add page
          </button>
        )}
      </div>
      {!project?.page_view ? (
        <Empty text="Pages are off in this project. Turn them on in its Features to use it as a collection." />
      ) : !isLoading && collection.pages.length === 0 ? (
        <Empty text="No pages in this collection yet." />
      ) : (
        <Table heads={["Page name", "Owner", "Access", "Last activity"]}>
          {collection.pages.map((doc) => (
            <PageRow key={doc.id} slug={workspaceSlug} doc={doc} showCollection={false} />
          ))}
        </Table>
      )}
    </div>
  );
});
