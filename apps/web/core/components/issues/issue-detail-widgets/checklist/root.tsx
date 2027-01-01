/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { GripVertical, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import type { TIssueServiceType } from "@incursion/types";
import { EIssuesStoreType } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
import useSWR from "swr";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useIssues } from "@/hooks/store/use-issues";
import type { TChecklistChange, TChecklistItem } from "@/services/checklist.service";
import { checklistService } from "@/services/checklist.service";
import { checklistProgress, sortOrderForMove } from "./helper";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled: boolean;
  issueServiceType: TIssueServiceType;
  /** The "Add to this item" chip was used: show the section with the new-item input open. */
  adding: boolean;
  onAddingChange: (adding: boolean) => void;
};

const failed = (message: string) => setToast({ type: TOAST_TYPE.ERROR, title: "Checklist", message });

/** A work item's checklist. Hidden while empty, unless someone is adding the first item. */
export function IssueChecklist(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled, issueServiceType, adding, onAddingChange } = props;
  const { issues: projectIssues } = useIssues(EIssuesStoreType.PROJECT);
  const { fetchSubIssues } = useIssueDetail(issueServiceType);
  const key = ["work-item-checklist", workspaceSlug, projectId, issueId];
  const { data: items = [], mutate } = useSWR(key, () => checklistService.list(workspaceSlug, projectId, issueId));
  const [draft, setDraft] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);

  const run = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
    } catch {
      failed(message);
    }
    await mutate();
  };

  const change = (id: string, fields: TChecklistChange) =>
    run(() => checklistService.update(workspaceSlug, projectId, issueId, id, fields), "The item was not saved.");

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    await run(() => checklistService.create(workspaceSlug, projectId, issueId, text), "The item was not added.");
  };

  const drop = (targetId: string) => {
    const order = dragged ? sortOrderForMove(items, dragged, targetId) : undefined;
    setDragged(null);
    if (dragged && order !== undefined) void change(dragged, { sort_order: order });
  };

  /** Each unticked item becomes a sub-item of this work item, then leaves the checklist. */
  const convert = async () => {
    setConverting(true);
    try {
      for (const item of items.filter((entry) => !entry.done)) {
        // oxlint-disable-next-line no-await-in-loop -- in list order, and a failure stops the rest
        await projectIssues.createIssue(workspaceSlug, projectId, { name: item.text, parent_id: issueId });
        // oxlint-disable-next-line no-await-in-loop -- delete only what became a sub-item
        await checklistService.remove(workspaceSlug, projectId, issueId, item.id);
      }
    } catch {
      failed("Not every item became a sub-item.");
    } finally {
      setConverting(false);
      await mutate();
      await fetchSubIssues(workspaceSlug, projectId, issueId);
    }
  };

  if (items.length === 0 && !adding) return null;

  return (
    <section className="flex flex-col gap-1 border-b border-subtle py-3">
      <header className="flex items-center gap-2">
        <h3 className="text-13 font-medium text-primary">Checklist</h3>
        <span className="text-12 text-tertiary">{checklistProgress(items)}</span>
        {!disabled && items.some((item) => !item.done) && (
          <div className="ml-auto">
            <CustomMenu
              customButton={<MoreHorizontal className="size-4 text-secondary" aria-label="Checklist actions" />}
              placement="bottom-end"
              disabled={converting}
              closeOnSelect
            >
              <CustomMenu.MenuItem onClick={() => void convert()}>Convert all to sub-items</CustomMenu.MenuItem>
            </CustomMenu>
          </div>
        )}
      </header>
      <ul className="flex flex-col">
        {items.map((item) => (
          <ChecklistRow
            // Remounts with the saved text when someone else edits it.
            key={`${item.id}:${item.text}`}
            item={item}
            disabled={disabled}
            onChange={(fields) => void change(item.id, fields)}
            onDelete={() =>
              void run(
                () => checklistService.remove(workspaceSlug, projectId, issueId, item.id),
                "The item was not removed."
              )
            }
            onDragStart={() => setDragged(item.id)}
            onDrop={() => drop(item.id)}
          />
        ))}
      </ul>
      {!disabled &&
        (adding ? (
          <input
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- opened on purpose to type the next item
            autoFocus
            className="rounded-sm border border-subtle bg-layer-1 px-2 py-1 text-13 text-primary outline-none"
            placeholder="New item"
            maxLength={500}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void add();
              if (event.key === "Escape") {
                setDraft("");
                onAddingChange(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="flex w-fit items-center gap-1 px-1 py-1 text-13 text-secondary hover:text-accent-primary"
            onClick={() => onAddingChange(true)}
          >
            <Plus className="size-3.5" /> Add item
          </button>
        ))}
    </section>
  );
}

type RowProps = {
  item: TChecklistItem;
  disabled: boolean;
  onChange: (fields: TChecklistChange) => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDrop: () => void;
};

function ChecklistRow({ item, disabled, onChange, onDelete, onDragStart, onDrop }: RowProps) {
  const [text, setText] = useState(item.text);
  const save = () => {
    const trimmed = text.trim();
    if (!trimmed) setText(item.text);
    else if (trimmed !== item.text) onChange({ text: trimmed });
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a place to drop dragged rows
    <li
      className="group flex items-center gap-2 rounded-sm px-1 py-0.5 hover:bg-layer-1"
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      {!disabled && (
        <span
          draggable
          onDragStart={onDragStart}
          className="cursor-grab text-tertiary opacity-0 group-hover:opacity-100"
          aria-label="Drag to reorder"
        >
          <GripVertical className="size-3.5" />
        </span>
      )}
      <input
        type="checkbox"
        checked={item.done}
        disabled={disabled}
        aria-label={item.done ? "Mark as not done" : "Mark as done"}
        onChange={(event) => onChange({ done: event.target.checked })}
      />
      <input
        className={`min-w-0 flex-1 bg-transparent text-13 outline-none ${item.done ? "text-tertiary line-through" : "text-primary"}`}
        value={text}
        maxLength={500}
        disabled={disabled}
        aria-label="Checklist item"
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            setText(item.text);
            event.currentTarget.blur();
          }
        }}
      />
      {!disabled && (
        <button
          type="button"
          className="text-tertiary opacity-0 group-hover:opacity-100 hover:text-primary"
          aria-label="Remove item"
          onClick={onDelete}
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </li>
  );
}
