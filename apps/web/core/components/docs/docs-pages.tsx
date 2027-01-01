/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import useSWR, { mutate as refresh } from "swr";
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
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { TPage } from "@incursion/types";
import { Avatar, CustomMenu } from "@incursion/ui";
import { calculateTimeAgo, cn, copyUrlToClipboard, getFileURL } from "@incursion/utils";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import type { TCollection, TDocsTab } from "./docs-data";
import { DOCS_TABS, collectionsOf, docsForTab, docsTabOf, updatedAt } from "./docs-data";
import { docApi } from "@/components/pages/navigation-pane/tab-panels/doc-extras";
import { TemplateStrip } from "./docs-templates";
import {
  collectionHref,
  docHref,
  pageService,
  useFollowedPages,
  useNewDocPlaces,
  useWorkspaceDocs,
} from "./use-workspace-docs";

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

/** A list of docs. A phone has room for the name, the time and the menu only. */
function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <table className="w-full table-fixed text-left text-13 max-md:[&_:is(th,td):not(:first-child,:nth-last-child(-n+2))]:hidden">
      <thead className="text-12 text-tertiary">
        <tr className="border-b border-subtle">
          {heads.map((head, index) => (
            <th key={head} className={cn("py-2 font-medium", { "w-[60%] md:w-[40%]": index === 0 })}>
              {head}
            </th>
          ))}
          <th className="w-10">
            <span className="sr-only">Actions</span>
          </th>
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

const PageRow = observer(function PageRow({
  slug,
  doc,
  showCollection,
  at,
}: {
  slug: string;
  doc: TPage;
  showCollection: boolean;
  at?: number;
}) {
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
        <td className="truncate py-2 text-secondary">
          {doc.project_ids?.[0] ? (getProjectById(doc.project_ids[0])?.name ?? "-") : "Standalone"}
        </td>
      )}
      <td className="py-2 text-secondary">
        <Owner userId={doc.owned_by} />
      </td>
      <td className="py-2">
        {/* A public doc is open to its collection's members, or to the whole workspace when standalone. */}
        <Access isPrivate={doc.access === 1} publicLabel={doc.project_ids?.[0] ? "Collection" : "Workspace"} />
      </td>
      <td className="py-2 text-tertiary">{timeAgo(at ?? doc.updated_at)}</td>
      <td className="py-2 text-right">
        <PageMenu slug={slug} doc={doc} />
      </td>
    </tr>
  );
});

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
        {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- it has a text; the rule does not look that deep */}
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

/** The docs behind a list of ids, in that order, leaving out any this person can no longer see. */
const docsByIds = (docs: TPage[], ids: string[]) =>
  ids.map((id) => docs.find((doc) => doc.id === id)).filter((doc): doc is TPage => doc !== undefined);

const DAY = 86_400_000;
/** "Today", "Yesterday" or "Earlier", from the start of the local day. */
const dayGroup = (time: number) => {
  const today = new Date().setHours(0, 0, 0, 0);
  return time >= today ? "Today" : time >= today - DAY ? "Yesterday" : "Earlier";
};

/** A page heading with "Start a new doc" and the template row under it, as on Docs > Home and Following. */
const DocsPageHead = observer(function DocsPageHead({
  workspaceSlug,
  title,
  note,
}: {
  workspaceSlug: string;
  title: string;
  note?: string;
}) {
  const { canWrite } = useNewDocPlaces();
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h1 className="text-20 font-semibold text-primary">{title}</h1>
        {note && <p className="mt-1 text-13 text-secondary">{note}</p>}
      </div>
      {canWrite && (
        <>
          <p className="flex items-center gap-3 text-13">
            <span className="font-medium text-primary">Start a new doc</span>
            <Link to={`/${workspaceSlug}/docs/templates`} className="text-accent-primary hover:underline">
              View all templates
            </Link>
          </p>
          <TemplateStrip workspaceSlug={workspaceSlug} />
        </>
      )}
    </div>
  );
});

/** Docs > Home: start a doc from a template, then the docs you opened last, by day. */
export const DocsHome = observer(function DocsHome({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: docs } = useWorkspaceDocs(workspaceSlug);
  const { data: views, isLoading } = useSWR(workspaceSlug ? ["viewed-pages", workspaceSlug] : null, async () => {
    const body = (await docApi(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/viewed-pages`)) as {
      views: { page_id: string; last_viewed_at: number }[];
    };
    return body.views;
  });
  const viewedAt = new Map((views ?? []).map((view) => [view.page_id, view.last_viewed_at * 1000]));
  const viewed = docsByIds(docs ?? [], [...viewedAt.keys()]);
  const groups = ["Today", "Yesterday", "Earlier"]
    .map((label) => ({ label, docs: viewed.filter((doc) => dayGroup(viewedAt.get(doc.id ?? "")!) === label) }))
    .filter((group) => group.docs.length > 0);

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-6 overflow-y-auto px-6 py-8">
      <DocsPageHead workspaceSlug={workspaceSlug} title="Recently viewed docs" />
      {!isLoading && groups.length === 0 && <Empty text="Docs you open show up here, newest first." />}
      {groups.map((group) => (
        <Table key={group.label} heads={[group.label, "Collection", "Owner", "Access", "Your last view"]}>
          {group.docs.map((doc) => (
            <PageRow key={doc.id} slug={workspaceSlug} doc={doc} showCollection at={viewedAt.get(doc.id ?? "")} />
          ))}
        </Table>
      ))}
    </div>
  );
});

/** Docs > Following: the docs you follow, most recently updated first. */
export const DocsFollowing = observer(function DocsFollowing({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: docs } = useWorkspaceDocs(workspaceSlug);
  const { data: followed, isLoading } = useFollowedPages(workspaceSlug);
  const following = sortedBy(docsByIds(docs ?? [], followed ?? []), (a, b) => updatedAt(b) - updatedAt(a));
  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col gap-6 overflow-y-auto px-6 py-8">
      <DocsPageHead
        workspaceSlug={workspaceSlug}
        title="Following"
        note="Follow a doc from its header to keep it on this list."
      />
      {!isLoading && following.length === 0 && <Empty text="You don't follow any docs yet." />}
      {following.length > 0 && (
        <Table heads={["Title", "Collection", "Owner", "Access", "Last updated"]}>
          {following.map((doc) => (
            <PageRow key={doc.id} slug={workspaceSlug} doc={doc} showCollection />
          ))}
        </Table>
      )}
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
  const { canWrite } = useNewDocPlaces();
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
        <div className="flex flex-wrap items-center gap-2 pb-2 whitespace-nowrap">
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
          {canWrite && (
            <button
              type="button"
              onClick={() => toggleCreateProjectModal(true)}
              title="A collection is a project: its pages are the collection's pages."
              className="flex h-7 items-center gap-1 rounded-md bg-accent-primary px-2.5 text-13 font-medium text-on-accent"
            >
              <Plus className="size-3.5" /> New collection
            </button>
          )}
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
            className="flex h-8 flex-shrink-0 items-center gap-1 rounded-md bg-accent-primary px-3 text-13 font-medium text-on-accent"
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
