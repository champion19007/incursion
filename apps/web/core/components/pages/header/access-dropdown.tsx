/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { observer } from "mobx-react";
import { ChevronDown, Link2, Lock, UserPlus, Users, X } from "lucide-react";
import { EPageAccess } from "@incursion/constants";
import { Tooltip } from "@incursion/propel/tooltip";
import { Avatar } from "@incursion/ui";
import { cn, getFileURL } from "@incursion/utils";
import { SharePageModal } from "@/components/pages/modals/share-page-modal";
import { useMember } from "@/hooks/store/use-member";
import { usePageFlag } from "@/hooks/use-page-flag";
import { usePageOperations } from "@/hooks/use-page-operations";
import { useParams } from "next/navigation";
import type { TPageInstance } from "@/store/pages/base-page";

/**
 * "Doc Access" dropdown in the document header: shows the owner, lets the owner/admin
 * toggle between Workspace and Private access, provides a quick Copy link action, and opens
 * individual sharing when Private access is selected.
 */
export const PageAccessDropdown = observer(function PageAccessDropdown({ page }: { page: TPageInstance }) {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { pageOperations } = usePageOperations({ page });
  const { isPageSharingEnabled } = usePageFlag({ workspaceSlug: slug });
  const {
    workspace: { getWorkspaceMemberDetails },
  } = useMember();
  const [open, setOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number }>({ top: 0, right: 12 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const isPublic = page.access === EPageAccess.PUBLIC;
  const canChange = page.canCurrentUserChangeAccess && !page.archived_at;
  const canShareIndividuals =
    isPageSharingEnabled && page.isCurrentUserOwner && !page.archived_at && (!isPublic || canChange);
  const owner = getWorkspaceMemberDetails(page.owned_by ?? "")?.member;
  const ownerName = owner?.display_name ?? "Owner";

  const updatePosition = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCoords({
      top: rect.bottom + 6,
      right: Math.max(8, window.innerWidth - rect.right),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const setAccessMode = async (targetPublic: boolean) => {
    if (!canChange || busy || isPublic === targetPublic) return;
    setBusy(true);
    try {
      await Promise.resolve(pageOperations.toggleAccess());
    } finally {
      setBusy(false);
    }
  };

  const openIndividuals = async () => {
    if (!canShareIndividuals || busy) return;
    if (isPublic && canChange) {
      setBusy(true);
      try {
        await Promise.resolve(pageOperations.toggleAccess());
      } finally {
        setBusy(false);
      }
    }
    setOpen(false);
    setShareModalOpen(true);
  };

  return (
    <>
      {isPageSharingEnabled && (
        <SharePageModal isOpen={shareModalOpen} onClose={() => setShareModalOpen(false)} page={page} />
      )}
      <div className="relative">
        <Tooltip
          tooltipContent={
            isPublic
              ? "Workspace — Anyone in your workspace can access"
              : "Private — Only owner and invited people can access"
          }
          position="bottom"
        >
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-label="Doc Access"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2 text-12 font-medium text-secondary transition-colors hover:bg-layer-1 hover:text-primary"
          >
            {isPublic ? <Users className="size-3.5" /> : <Lock className="size-3.5" />}
            <ChevronDown className="size-3 text-tertiary" />
          </button>
        </Tooltip>

        {open &&
          createPortal(
            <div
              ref={popoverRef}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the plain tag cannot hold or look like this
              role="dialog"
              aria-label="Doc Access"
              style={{ top: coords.top, right: coords.right }}
              className="shadow-lg fixed z-50 w-72 rounded-xl border border-subtle bg-surface-1 p-3"
            >
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-13 font-semibold text-primary">Doc Access</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Doc Access"
                  className="rounded-sm p-0.5 text-tertiary hover:bg-layer-1 hover:text-primary"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              <div className="mb-2.5 flex items-center gap-2.5 px-1">
                <Avatar src={getFileURL(owner?.avatar_url ?? "")} name={ownerName} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-13 font-medium text-primary">{ownerName}</p>
                  <p className="text-11 text-tertiary">Owner</p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div
                  className={cn(
                    "rounded-lg border p-2.5 text-left transition-colors",
                    isPublic ? "border-accent-strong/40 bg-accent-primary/10" : "border-subtle bg-surface-1"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={!canChange || busy}
                      onClick={() => void setAccessMode(true)}
                      className="flex flex-1 items-center gap-2 text-left text-13 font-medium text-primary disabled:cursor-default disabled:opacity-80"
                    >
                      <span
                        className={cn(
                          "grid size-3.5 shrink-0 place-items-center rounded-full border",
                          isPublic ? "border-accent-primary" : "border-strong"
                        )}
                      >
                        {isPublic && <span className="size-2 rounded-full bg-accent-primary" />}
                      </span>
                      <Users className="size-3.5 text-secondary" />
                      Workspace
                    </button>
                    <button
                      type="button"
                      onClick={() => pageOperations.copyLink()}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-11 font-medium text-secondary hover:bg-layer-2 hover:text-primary"
                    >
                      <Link2 className="size-3" />
                      Copy link
                    </button>
                  </div>
                  <p className="mt-1 pl-5 text-11 text-secondary">Anyone in your workspace can access this doc</p>
                </div>

                <div
                  className={cn(
                    "rounded-lg border p-2.5 text-left transition-colors",
                    !isPublic ? "border-accent-strong/40 bg-accent-primary/10" : "border-subtle bg-surface-1"
                  )}
                >
                  <button
                    type="button"
                    disabled={!canChange || busy}
                    onClick={() => void setAccessMode(false)}
                    className="w-full text-left disabled:cursor-default disabled:opacity-80"
                  >
                    <span className="flex items-center gap-2 text-13 font-medium text-primary">
                      <span
                        className={cn(
                          "grid size-3.5 shrink-0 place-items-center rounded-full border",
                          !isPublic ? "border-accent-primary" : "border-strong"
                        )}
                      >
                        {!isPublic && <span className="size-2 rounded-full bg-accent-primary" />}
                      </span>
                      <Lock className="size-3.5 text-secondary" />
                      Private
                    </span>
                    <p className="mt-1 pl-5 text-11 text-secondary">
                      Optionally add access to individuals and notify them.
                    </p>
                  </button>
                  {canShareIndividuals && (
                    <div className="mt-2 pl-5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void openIndividuals()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-accent-primary px-2.5 py-1 text-11 font-medium text-on-accent hover:opacity-90 disabled:opacity-60"
                      >
                        <UserPlus className="size-3" />
                        Add Individuals
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )}
      </div>
    </>
  );
});
