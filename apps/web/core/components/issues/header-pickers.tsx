// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import type { ReactNode } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronDown, Plus, User, Users, Workflow } from "lucide-react";
import { Popover } from "@incursion/propel/popover";
import { EViewAccess } from "@incursion/types";
import { cn } from "@incursion/utils";
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useProjectState } from "@/hooks/store/use-project-state";
import { boardStates, workflowNames, workflowOf } from "@/lib/workflow-templates";
import { useProjectView } from "@/hooks/store/use-project-view";
import { useUser } from "@/hooks/store/user";

/** An item opens a page (href) or does something in place (onSelect). */
type TMenuItem = { id: string; name: string; href?: string; onSelect?: () => void; icon?: ReactNode; active?: boolean };

/** A pill that opens a searchable list, in groups, with an optional action above and below. */
function SearchMenu({
  label,
  groups,
  top,
  footer,
}: {
  label: ReactNode;
  groups: { title?: string; items: TMenuItem[] }[];
  top?: (close: () => void) => ReactNode;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const close = () => setOpen(false);
  const match = (item: TMenuItem) => item.name.toLowerCase().includes(query.trim().toLowerCase());

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Button className="flex h-7 items-center gap-1 rounded-md border border-subtle px-2 text-13 text-secondary hover:bg-layer-transparent-hover">
        {label}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </Popover.Button>
      <Popover.Panel
        side="bottom"
        align="start"
        positionerClassName="z-30"
        className="flex w-72 flex-col rounded-lg border border-strong bg-surface-1 p-1.5 shadow-raised-200"
      >
        {top?.(close)}
        <input
          // oxlint-disable-next-line jsx_a11y/no-autofocus -- the menu exists to search
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Type to search..."
          aria-label="Search"
          className="m-1 rounded-md border border-accent-strong bg-transparent px-2 py-1.5 text-13 outline-none"
        />
        <div className="max-h-72 overflow-y-auto">
          {groups.every((group) => !group.items.some(match)) && (
            <p className="px-2 py-2 text-13 text-tertiary">Nothing here yet.</p>
          )}
          {groups.map((group) => {
            const items = group.items.filter(match);
            if (items.length === 0) return null;
            return (
              <div key={group.title ?? "items"} className="py-1">
                {group.title && <p className="px-2 py-1 text-12 text-tertiary">{group.title}</p>}
                {items.map((item) => {
                  const className = cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-13 text-primary hover:bg-layer-transparent-hover",
                    item.active && "bg-layer-transparent-active font-medium"
                  );
                  const body = (
                    <>
                      {item.icon}
                      <span className="truncate">{item.name}</span>
                    </>
                  );
                  return item.href ? (
                    <Link key={item.id} href={item.href} onClick={close} className={className}>
                      {body}
                    </Link>
                  ) : (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        item.onSelect?.();
                        close();
                      }}
                      className={className}
                    >
                      {body}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        {footer && <div className="mt-1 border-t border-subtle pt-1">{footer}</div>}
      </Popover.Panel>
    </Popover>
  );
}

/** A project's workflows (Engineering, Feature requests, ...); the board shows the chosen one's columns. */
export const WorkflowPicker = observer(function WorkflowPicker({
  slug,
  projectId,
}: {
  slug: string;
  projectId: string;
}) {
  const { getProjectStates, boardWorkflow, setBoardWorkflow } = useProjectState();
  const states = getProjectStates(projectId) ?? [];
  const shown = workflowOf(boardStates(states, boardWorkflow[projectId])[0] ?? {});
  const items = workflowNames(states).map((name) => ({
    id: name,
    name,
    active: name === shown,
    onSelect: () => setBoardWorkflow(projectId, name),
  }));
  return (
    <SearchMenu
      label={
        <>
          Workflow: <span className="font-medium text-primary">{shown}</span>
        </>
      }
      groups={[{ items }]}
      footer={
        <Link
          href={`/${slug}/settings/workflows/`}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-13 text-primary hover:bg-layer-transparent-hover"
        >
          <Workflow className="size-3.5" />
          Edit workflows
        </Link>
      }
    />
  );
});

/** Spaces are saved views: private ones are yours, public ones the whole project shares. */
export const SpacesPicker = observer(function SpacesPicker({ slug, projectId }: { slug: string; projectId: string }) {
  const { fetchViews, getProjectViews } = useProjectView();
  const { toggleCreateViewModal } = useCommandPalette();
  const { data: currentUser } = useUser();
  useSWR(["project-views", projectId], () => fetchViews(slug, projectId));
  const views = getProjectViews(projectId) ?? [];
  const item = (view: (typeof views)[number], icon: ReactNode) => ({
    id: view.id,
    name: view.name,
    href: `/${slug}/projects/${projectId}/views/${view.id}`,
    icon,
  });
  const personal = views.filter((view) => view.access === EViewAccess.PRIVATE && view.owned_by === currentUser?.id);
  const shared = views.filter((view) => view.access === EViewAccess.PUBLIC);

  return (
    <SearchMenu
      label={
        <>
          <Users className="size-3.5" />
          <span className="font-medium text-primary">All work items</span>
        </>
      }
      // oxlint-disable-next-line react/no-unstable-nested-components -- a render function, not a component
      top={(close) => (
        <button
          type="button"
          onClick={() => {
            close();
            toggleCreateViewModal(true);
          }}
          className="mb-1 flex items-center justify-center gap-1 rounded-md bg-layer-2 py-1.5 text-13 text-secondary hover:text-primary"
        >
          <Plus className="size-3.5" />
          Create new space
        </button>
      )}
      groups={[
        { title: "Personal spaces", items: personal.map((view) => item(view, <User className="size-3.5" />)) },
        { title: "Shared spaces", items: shared.map((view) => item(view, <Users className="size-3.5" />)) },
      ]}
    />
  );
});
