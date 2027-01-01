// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// "Activity" in the top bar: your feed (all, comments, mentions) in a panel over the right side,
// without leaving the page. The same feed as on Home.

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { Activity, X } from "lucide-react";
import { cn } from "@incursion/utils";
import { MyActivityPanel } from "@/components/home/my-work/activity";
import { useUser } from "@/hooks/store/user";

export const ActivityFeedButton = observer(function ActivityFeedButton() {
  const [isOpen, setIsOpen] = useState(false);
  const { workspaceSlug } = useParams();
  const pathname = usePathname();
  const { data: currentUser } = useUser();

  // Close when the page changes (a work item was opened from the feed) and on Escape.
  useEffect(() => setIsOpen(false), [pathname]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setIsOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  if (!workspaceSlug || !currentUser) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className={cn(
          "hidden h-[30px] items-center gap-1.5 rounded-lg border border-subtle bg-surface-1 px-2 text-12 font-semibold text-primary hover:bg-layer-1-hover md:flex",
          { "bg-layer-1": isOpen }
        )}
      >
        <Activity className="size-4 text-tertiary" />
        Activity
      </button>
      {isOpen && (
        <>
          <div className="fixed inset-0 z-30" aria-hidden onClick={() => setIsOpen(false)} />
          <div className="fixed top-14 right-2 bottom-2 z-30 flex w-[min(420px,calc(100vw-1rem))] animate-fade-in rounded-lg shadow-raised-200">
            <MyActivityPanel
              workspaceSlug={workspaceSlug.toString()}
              userId={currentUser.id}
              className="max-h-none w-full"
              action={
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close activity"
                  className="grid size-6 place-items-center rounded text-tertiary hover:bg-layer-1-hover hover:text-primary"
                >
                  <X className="size-4" />
                </button>
              }
            />
          </div>
        </>
      )}
    </>
  );
});
