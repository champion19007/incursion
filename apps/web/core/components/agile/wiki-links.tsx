// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, X } from "lucide-react";
import useSWR from "swr";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { planningError } from "@/components/planning/styles";
import { agileService } from "@/services/agile.service";
import type { AgileWikiLink } from "@/services/agile.service";
import { AgileDialog, agileInput } from "./primitives";

type TDraft = Partial<AgileWikiLink> & { key: string };
const iconButton =
  "grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-secondary hover:bg-layer-transparent-hover hover:text-primary disabled:cursor-default disabled:opacity-40";

/** Links the team keeps beside the wiki, in the order an admin put them. */
export function WikiLinks({
  workspaceSlug,
  projectId,
  canEdit,
}: {
  workspaceSlug: string;
  projectId: string;
  canEdit: boolean;
}) {
  const links = useSWR(["agile-wiki-links", workspaceSlug, projectId], () =>
    agileService.wikiLinks(workspaceSlug, projectId)
  );
  const [editing, setEditing] = useState(false);
  // Nothing to show and nothing to do here.
  if (!links.data || (links.data.length === 0 && !canEdit)) return null;
  return (
    <section aria-label="Wiki links">
      <div className="mb-1 flex h-8 items-center justify-between px-2">
        <h2 className="text-12 font-medium text-secondary">Links</h2>
        {canEdit && (
          <Button variant="ghost" size="base" onClick={() => setEditing(true)}>
            {links.data.length ? "Edit" : "Add"}
          </Button>
        )}
      </div>
      <ul className="flex flex-col">
        {links.data.map((link) => (
          <li key={link.id}>
            <a
              className="flex min-h-8 items-center gap-2 rounded-md px-2 text-13 text-primary hover:bg-layer-transparent-hover"
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="truncate">{link.title || link.url}</span>
              <ExternalLink className="size-3 shrink-0 text-tertiary" aria-hidden />
            </a>
          </li>
        ))}
        {links.data.length === 0 && (
          <li className="px-2 text-12 leading-5 text-secondary">Keep the addresses your team often needs here.</li>
        )}
      </ul>
      {editing && (
        <LinksDialog
          saved={links.data}
          onClose={() => setEditing(false)}
          onSave={async (list) => {
            await links.mutate(await agileService.saveWikiLinks(workspaceSlug, projectId, list), {
              revalidate: false,
            });
          }}
        />
      )}
    </section>
  );
}

function LinksDialog({
  saved,
  onClose,
  onSave,
}: {
  saved: AgileWikiLink[];
  onClose: () => void;
  onSave: (links: Partial<AgileWikiLink>[]) => Promise<void>;
}) {
  const blank = (): TDraft => ({ key: crypto.randomUUID(), title: "", url: "" });
  const [drafts, setDrafts] = useState<TDraft[]>(() =>
    saved.length ? saved.map((link) => Object.assign({ key: link.id }, link)) : [blank()]
  );
  const [busy, setBusy] = useState(false);
  const update = (key: string, change: Partial<TDraft>) =>
    setDrafts((list) => list.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));
  const move = (index: number, by: number) =>
    setDrafts((list) => {
      const next = [...list];
      next.splice(index + by, 0, ...next.splice(index, 1));
      return next;
    });
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await onSave(drafts.filter((d) => d.url?.trim()).map(({ id, title, url }) => ({ id, title, url })));
      onClose();
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Links not saved", message: planningError(cause) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <AgileDialog title="Wiki links" onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-3">
        {drafts.map((draft, index) => (
          <div key={draft.key} className="flex items-center gap-1.5 max-sm:flex-wrap">
            <input
              className={`${agileInput} sm:!w-48`}
              aria-label="Link title"
              placeholder="Title"
              value={draft.title ?? ""}
              maxLength={255}
              onChange={(event) => update(draft.key, { title: event.target.value })}
            />
            <input
              className={`${agileInput} sm:flex-1`}
              aria-label="Link address"
              placeholder="https://"
              type="url"
              value={draft.url ?? ""}
              onChange={(event) => update(draft.key, { url: event.target.value })}
            />
            <button
              type="button"
              className={iconButton}
              aria-label="Move up"
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUp className="size-4" />
            </button>
            <button
              type="button"
              className={iconButton}
              aria-label="Move down"
              disabled={index === drafts.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDown className="size-4" />
            </button>
            <button
              type="button"
              className={iconButton}
              aria-label="Remove link"
              onClick={() => setDrafts((list) => list.filter((other) => other.key !== draft.key))}
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="xl"
          className="self-start"
          onClick={() => setDrafts((list) => [...list, blank()])}
        >
          Add another link
        </Button>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="xl" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="xl" loading={busy}>
            Save links
          </Button>
        </div>
      </form>
    </AgileDialog>
  );
}
