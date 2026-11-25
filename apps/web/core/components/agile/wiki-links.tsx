/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { planningError } from "@/components/planning/styles";
import { agileService, type AgileWikiLink } from "@/services/agile.service";

type TDraft = Partial<AgileWikiLink> & { key: string };

/** Taiga's wiki links: an ordered list of links beside the wiki, kept by project admins. */
export function WikiLinks({ workspaceSlug, projectId }: { workspaceSlug: string; projectId: string }) {
  const links = useSWR(["agile-wiki-links", workspaceSlug, projectId], () =>
    agileService.wikiLinks(workspaceSlug, projectId)
  );
  const [drafts, setDrafts] = useState<TDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const startEditing = () => {
    setError("");
    // Copies on purpose: the drafts are edited while the saved list stays as it was.
    // oxlint-disable-next-line no-map-spread
    setDrafts((links.data ?? []).map((link) => ({ ...link, key: link.id })));
  };
  const update = (index: number, change: Partial<TDraft>) =>
    setDrafts((list) => list?.map((draft, i) => (i === index ? { ...draft, ...change } : draft)) ?? null);
  const move = (index: number, by: number) =>
    setDrafts((list) => {
      if (!list || index + by < 0 || index + by >= list.length) return list;
      const next = [...list];
      [next[index], next[index + by]] = [next[index + by]!, next[index]!];
      return next;
    });

  const save = async () => {
    if (!drafts) return;
    setBusy(true);
    setError("");
    try {
      const saved = await agileService.saveWikiLinks(
        workspaceSlug,
        projectId,
        drafts.filter((draft) => draft.url?.trim()).map(({ id, title, url }) => ({ id, title, url }))
      );
      await links.mutate(saved, { revalidate: false });
      setDrafts(null);
    } catch (cause) {
      setError(planningError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-4" aria-label="Wiki links">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-12 font-medium text-secondary">Links</h3>
        {!drafts && (
          <button type="button" className="qa-button qa-button-quiet" onClick={startEditing}>
            Edit
          </button>
        )}
      </div>
      {!drafts && (
        <ul className="mt-1 flex flex-col gap-1">
          {(links.data ?? []).map((link) => (
            <li key={link.id}>
              <a className="qa-wiki-link block truncate" href={link.url} target="_blank" rel="noopener noreferrer">
                {link.title || link.url}
              </a>
            </li>
          ))}
          {links.data?.length === 0 && <li className="text-12 text-secondary">No links yet.</li>}
        </ul>
      )}
      {drafts && (
        <div className="mt-2 flex flex-col gap-2">
          {drafts.map((draft, index) => (
            <div key={draft.key} className="flex flex-col gap-1 rounded-sm border border-subtle p-2">
              <input
                className="qa-input"
                aria-label="Link title"
                placeholder="Title"
                value={draft.title ?? ""}
                maxLength={255}
                onChange={(e) => update(index, { title: e.target.value })}
              />
              <input
                className="qa-input"
                aria-label="Link address"
                placeholder="https://"
                type="url"
                value={draft.url ?? ""}
                onChange={(e) => update(index, { url: e.target.value })}
              />
              <div className="flex gap-1">
                <button type="button" className="qa-button qa-button-quiet" onClick={() => move(index, -1)}>
                  Up
                </button>
                <button type="button" className="qa-button qa-button-quiet" onClick={() => move(index, 1)}>
                  Down
                </button>
                <button
                  type="button"
                  className="qa-button qa-button-quiet"
                  onClick={() => setDrafts((list) => list?.filter((_, i) => i !== index) ?? null)}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="qa-button qa-button-quiet"
            onClick={() => setDrafts((list) => [...(list ?? []), { key: crypto.randomUUID(), title: "", url: "" }])}
          >
            Add link
          </button>
          <div className="flex gap-2">
            <button type="button" className="qa-button" disabled={busy} onClick={() => void save()}>
              Save
            </button>
            <button type="button" className="qa-button qa-button-quiet" disabled={busy} onClick={() => setDrafts(null)}>
              Cancel
            </button>
          </div>
          {error && (
            <p className="qa-blocked text-12" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
