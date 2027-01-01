/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { mutate } from "swr";
import { Check, ChevronDown, FileText, Folder, Plus, X } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { getPageName } from "@incursion/utils";
import { collectionHref, docHref } from "@/components/docs/use-workspace-docs";
import { EPageStoreType, usePageStore } from "@/hooks/store";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import type { TPageInstance } from "@/store/pages/base-page";

function uniqueCollectionIdentifier(name: string, taken: Set<string>): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const base = (letters && /^[A-Z]/.test(letters) ? letters : `COL${letters}`).slice(0, 9) || "COL";
  let candidate = base;
  for (let i = 2; taken.has(candidate); i += 1) {
    const suffix = String(i);
    candidate = `${base.slice(0, 12 - suffix.length)}${suffix}`;
  }
  return candidate;
}

/**
 * Inline collection control rendered directly beneath the document title:
 * shows "Add to Collections +" when standalone, or the current collection chip with quick switch/remove,
 * opening a "Search or Create Collection" popover.
 */
export const DocCollectionPill = observer(function DocCollectionPill({
  workspaceSlug,
  currentProjectId,
  page,
}: {
  workspaceSlug: string;
  currentProjectId: string;
  page: TPageInstance;
}) {
  const router = useAppRouter();
  const { movePage } = usePageStore(EPageStoreType.PROJECT);
  const { joinedProjectIds, totalProjectIds, getProjectById, createProject } = useProject();
  const { allowPermissions, getProjectRoleByWorkspaceSlugAndProjectId } = useUserPermissions();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const collections = useMemo(
    () =>
      joinedProjectIds
        .map((id) => getProjectById(id))
        .filter(
          (project): project is NonNullable<typeof project> =>
            project !== undefined &&
            project.page_view &&
            (getProjectRoleByWorkspaceSlugAndProjectId(workspaceSlug, project.id) ?? 0) >= EUserPermissions.MEMBER
        ),
    [joinedProjectIds, getProjectById, getProjectRoleByWorkspaceSlugAndProjectId, workspaceSlug]
  );

  const currentProject = currentProjectId ? getProjectById(currentProjectId) : undefined;
  const canMove = page.canCurrentUserMovePage && !page.archived_at && !page.is_locked;
  const canCreateCollection = allowPermissions(
    [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
    EUserPermissionsLevel.WORKSPACE,
    workspaceSlug
  );

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  if (!canMove) {
    if (!currentProjectId) return null;
    return (
      <div className="mb-3 flex items-center">
        <Link
          href={collectionHref(workspaceSlug, currentProjectId)}
          className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-layer-1 px-2.5 py-1 text-12 font-medium text-secondary hover:text-primary"
        >
          <Folder className="size-3.5 text-tertiary" />
          <span className="max-w-48 truncate">{currentProject?.name ?? "Collection"}</span>
        </Link>
      </div>
    );
  }

  const moveTo = async (nextProjectId: string | null, nextName?: string) => {
    const normalized = nextProjectId ?? "";
    if (!page.id || busy) return;
    if (normalized === currentProjectId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      await movePage(workspaceSlug, currentProjectId, page.id, nextProjectId);
      void mutate(["workspace-docs", workspaceSlug]);
      setOpen(false);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: nextProjectId ? "Moved to collection" : "Moved to Standalone",
        message: nextProjectId
          ? `${getPageName(page.name)} is now under ${nextName ?? getProjectById(nextProjectId)?.name ?? "the collection"}.`
          : `${getPageName(page.name)} is now a standalone doc.`,
      });
      router.push(docHref(workspaceSlug, { id: page.id, project_ids: nextProjectId ? [nextProjectId] : [] }));
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not change collection",
        message: (error as { detail?: string } | undefined)?.detail ?? "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const createAndAssign = async (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed || busy || !canCreateCollection) return;
    setBusy(true);
    try {
      const taken = new Set(
        (totalProjectIds ?? [])
          .map((id) => getProjectById(id)?.identifier?.toUpperCase())
          .filter((identifier): identifier is string => Boolean(identifier))
      );
      const created = await createProject(workspaceSlug, {
        name: trimmed,
        identifier: uniqueCollectionIdentifier(trimmed, taken),
        network: 2,
        page_view: true,
      });
      if (created?.id && page.id) {
        await movePage(workspaceSlug, currentProjectId, page.id, created.id);
        void mutate(["workspace-docs", workspaceSlug]);
        setOpen(false);
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: "Collection created",
          message: `${getPageName(page.name)} added to ${created.name}.`,
        });
        router.push(docHref(workspaceSlug, { id: page.id, project_ids: [created.id] }));
      }
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not create collection",
        message: (error as { detail?: string; message?: string } | undefined)?.detail ?? "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const trimmed = query.trim();
  const lowered = trimmed.toLowerCase();
  const filtered = collections.filter((project) => project.name.toLowerCase().includes(lowered));
  const exactMatch = collections.some((project) => project.name.trim().toLowerCase() === lowered);
  // Always offered first, as in the New page and Create in pickers.
  const showStandaloneOption =
    !lowered || "none standalone remove".includes(lowered) || "none (standalone)".includes(lowered);
  const showCreateOption = Boolean(trimmed) && !exactMatch && canCreateCollection;

  return (
    <div ref={containerRef} className="relative mb-3 inline-flex items-center">
      {currentProjectId ? (
        <div className="inline-flex items-center gap-1 rounded-md border border-subtle bg-layer-1 px-2.5 py-1 text-12 font-medium text-secondary">
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-label={`Collection: ${currentProject?.name ?? "Collection"}`}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-primary disabled:opacity-60"
          >
            <Folder className="size-3.5 text-tertiary" />
            <span className="max-w-52 truncate">{busy ? "Moving…" : (currentProject?.name ?? "Collection")}</span>
            <ChevronDown className="size-3 text-tertiary" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void moveTo(null)}
            title="Remove from collection (make Standalone)"
            aria-label="Remove from collection"
            className="ml-0.5 rounded-sm p-0.5 text-tertiary transition-colors hover:bg-layer-2 hover:text-primary disabled:opacity-60"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : (
        <div className="inline-flex items-center gap-1.5">
          <Folder className="size-3.5 text-tertiary" />
          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-label="Add to Collections"
            className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-layer-1 px-2.5 py-1 text-12 font-medium text-secondary transition-colors hover:bg-layer-2 hover:text-primary disabled:opacity-60"
          >
            <span>{busy ? "Moving…" : "Add to Collections"}</span>
            <Plus className="size-3.5 text-tertiary" />
          </button>
        </div>
      )}

      {open && (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- listens to keys pressed in the controls inside
        <div
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
          role="dialog"
          aria-label="Collections"
          className="shadow-lg absolute top-full left-0 z-30 mt-1.5 w-72 rounded-lg border border-subtle bg-surface-1 p-1.5"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                setOpen(false);
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (filtered.length === 1 && exactMatch) {
                  void moveTo(filtered[0]!.id, filtered[0]!.name);
                } else if (showCreateOption) {
                  void createAndAssign(trimmed);
                } else if (filtered.length > 0) {
                  void moveTo(filtered[0]!.id, filtered[0]!.name);
                }
              }
            }}
            placeholder="Search or Create Collection"
            className="mb-1 h-8 w-full rounded-md border border-subtle bg-surface-2 px-2.5 text-13 text-primary placeholder:text-placeholder focus:border-accent-strong focus:outline-none"
          />
          <div className="max-h-56 overflow-y-auto py-0.5">
            {showStandaloneOption && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void moveTo(null)}
                className="mb-0.5 flex w-full items-center justify-between gap-2 rounded-md border-b border-subtle px-2.5 pt-1.5 pb-2 text-left text-13 text-primary hover:bg-layer-1 disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <FileText className="size-3.5 shrink-0 text-tertiary" />
                  None (Standalone)
                </span>
                {!currentProjectId && <Check className="size-3.5 shrink-0 text-accent-primary" />}
              </button>
            )}
            {filtered.map((project) => (
              <button
                key={project.id}
                type="button"
                disabled={busy}
                onClick={() => void moveTo(project.id, project.name)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-13 text-primary hover:bg-layer-1 disabled:opacity-60"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Folder className="size-3.5 shrink-0 text-tertiary" />
                  <span className="truncate">{project.name}</span>
                </span>
                {project.id === currentProjectId && <Check className="size-3.5 shrink-0 text-accent-primary" />}
              </button>
            ))}
            {showCreateOption && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void createAndAssign(trimmed)}
                className="mt-0.5 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-13 font-medium text-accent-primary hover:bg-layer-1 disabled:opacity-60"
              >
                <Plus className="size-3.5 shrink-0" />
                <span className="truncate">Create collection &ldquo;{trimmed}&rdquo;</span>
              </button>
            )}
            {filtered.length === 0 && !showStandaloneOption && !showCreateOption && (
              <p className="px-2.5 py-2 text-12 text-tertiary">No collections found</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
