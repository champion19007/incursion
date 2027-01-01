// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { Link, useSearchParams } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { calculateTimeAgo, cn } from "@incursion/utils";
import { ToolbarSearch } from "@/components/common/labelled-control";
import { RichTextEditor } from "@/components/editor/rich-text";
import { planningError } from "@/components/planning/styles";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { agileService } from "@/services/agile.service";
import type { AgileWikiPage } from "@/services/agile.service";
import { useCanPlan } from "./planning-actions";
import {
  AgileDialog,
  agileField,
  AgileHeading,
  agileHint,
  agileInput,
  AgilePage,
  EmptyState,
  ListLoading,
  LoadFailed,
  Pager,
} from "./primitives";
import { WikiLinks } from "./wiki-links";

type Props = { workspaceSlug: string; projectId: string };

/** The project's shared pages under short addresses, read here and written in the page editor. */
export const AgileWiki = observer(function AgileWiki({
  workspaceSlug,
  projectId,
  canConfigure,
}: Props & { canConfigure: boolean }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const canPlan = useCanPlan(workspaceSlug, projectId);
  const pages = useSWR(
    ["agile-wiki", workspaceSlug, projectId, page, search],
    () => agileService.wiki(workspaceSlug, projectId, { page, search }),
    { keepPreviousData: true }
  );
  const first = pages.data?.results[0];
  // Without a page in the address, the first one is open.
  const selected = params.get("wiki") || first?.slug || first?.id || "";
  const detail = useSWR(selected ? ["agile-wiki-detail", workspaceSlug, projectId, selected] : null, () =>
    agileService.wiki(workspaceSlug, projectId, { slug: selected })
  );
  const current = detail.data?.results[0];
  const empty = pages.data?.count === 0 && !search && !params.get("wiki");
  const open = (value: AgileWikiPage) => setParams({ view: "wiki", wiki: value.slug || value.id });
  const newPage = canPlan && (
    <Button variant="primary" size="xl" onClick={() => setCreating(true)}>
      {t("agile.wiki.new_page")}
    </Button>
  );

  return (
    <AgilePage>
      <AgileHeading title={t("agile.workbench.view_wiki")} description={t("agile.wiki.purpose")}>
        {/* An empty wiki has the button in the middle of the page. */}
        {!empty && newPage}
      </AgileHeading>
      {pages.isLoading && !pages.data && <ListLoading />}
      {pages.error && !pages.data && (
        <LoadFailed message={planningError(pages.error)} onRetry={() => void pages.mutate()} />
      )}
      {empty && (
        <EmptyState title={t("agile.wiki.home_title")} action={newPage}>
          {t("agile.wiki.home_body")}
        </EmptyState>
      )}
      {pages.data && !empty && (
        <div className="grid items-start gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="flex min-w-0 flex-col gap-4">
            <ToolbarSearch
              value={search}
              placeholder={t("agile.wiki.search_placeholder")}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
            <nav aria-label={t("agile.wiki.pages_label")} className="flex flex-col">
              {pages.data.results.map((value) => {
                const active = selected === value.slug || selected === value.id;
                return (
                  <button
                    key={value.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => open(value)}
                    className={cn(
                      "min-h-8 cursor-pointer truncate rounded-md px-2 text-left text-13",
                      active
                        ? "bg-layer-transparent-active font-medium text-primary"
                        : "text-secondary hover:bg-layer-transparent-hover hover:text-primary"
                    )}
                  >
                    {value.name || t("agile.wiki.untitled")}
                  </button>
                );
              })}
              {pages.data.count === 0 && <p className="px-2 text-13 text-secondary">{t("agile.wiki.no_matches")}</p>}
              <Pager page={page} next={pages.data.next_page} onPage={setPage} />
            </nav>
            <WikiLinks workspaceSlug={workspaceSlug} projectId={projectId} canEdit={canConfigure} />
          </aside>
          <div className="min-w-0">
            {detail.isLoading && <ListLoading rows={4} />}
            {detail.error && !detail.data && (
              <LoadFailed message={t("agile.wiki.page_failed")} onRetry={() => void detail.mutate()} />
            )}
            {selected && detail.data && !current && (
              <EmptyState title={t("agile.wiki.not_found_title")}>{t("agile.wiki.not_found_body")}</EmptyState>
            )}
            {current && (
              <WikiPage
                key={`${current.id}-${current.updated_at}`}
                workspaceSlug={workspaceSlug}
                projectId={projectId}
                page={current}
                canEdit={canPlan}
                onRenamed={(slug) => {
                  setParams({ view: "wiki", wiki: slug });
                  void pages.mutate();
                }}
              />
            )}
          </div>
        </div>
      )}
      {empty && (
        <div className="mt-6 max-w-80">
          <WikiLinks workspaceSlug={workspaceSlug} projectId={projectId} canEdit={canConfigure} />
        </div>
      )}
      {creating && (
        <CreateDialog
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            open(created);
            void pages.mutate();
          }}
        />
      )}
    </AgilePage>
  );
});

/** One page as it reads, with the way to the editor and its address. */
const WikiPage = observer(function WikiPage({
  workspaceSlug,
  projectId,
  page,
  canEdit,
  onRenamed,
}: Props & { page: AgileWikiPage; canEdit: boolean; onRenamed: (slug: string) => void }) {
  const { t } = useTranslation();
  const { getWorkspaceBySlug } = useWorkspace();
  const workspace = getWorkspaceBySlug(workspaceSlug);
  const [busy, setBusy] = useState(false);
  const rename = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = String(new FormData(event.currentTarget).get("slug"));
    setBusy(true);
    try {
      await agileService.renameWiki(workspaceSlug, projectId, page.id, slug);
      onRenamed(slug);
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.wiki.address_not_saved"), message: planningError(cause) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="rounded-lg border border-subtle p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-20 font-semibold text-primary">{page.name || t("agile.wiki.untitled")}</h2>
          <p className="text-12 text-secondary">
            {t("agile.wiki.updated", { time: calculateTimeAgo(page.updated_at) })}
          </p>
        </div>
        <Link
          className={getButtonStyling("secondary", "xl")}
          to={`/${workspaceSlug}/projects/${projectId}/pages/${page.id}`}
        >
          {canEdit ? t("agile.wiki.open_editor") : t("agile.wiki.open_page")}
        </Link>
      </div>
      <div className="mt-4">
        {workspace && (
          <RichTextEditor
            editable={false}
            id={`wiki-preview-${page.id}`}
            initialValue={page.html || "<p></p>"}
            workspaceSlug={workspaceSlug}
            workspaceId={workspace.id}
            projectId={projectId}
            containerClassName="min-h-40 !p-0"
          />
        )}
      </div>
      {canEdit && (
        <form onSubmit={rename} className="mt-6 flex items-end gap-2 border-t border-subtle pt-4">
          <label className={`${agileField} w-72`}>
            {t("agile.wiki.address")}
            <input
              name="slug"
              className={agileInput}
              defaultValue={page.slug || ""}
              required
              pattern="[\-a-zA-Z0-9_]+"
              maxLength={255}
            />
          </label>
          <Button type="submit" variant="secondary" size="xl" disabled={busy}>
            {t("agile.wiki.save_address")}
          </Button>
        </form>
      )}
    </article>
  );
});

function CreateDialog({
  workspaceSlug,
  projectId,
  onClose,
  onCreated,
}: Props & { onClose: () => void; onCreated: (page: AgileWikiPage) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const create = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      onCreated(
        await agileService.createWiki(workspaceSlug, projectId, String(data.get("name")), String(data.get("slug")))
      );
    } catch (cause) {
      setToast({ type: TOAST_TYPE.ERROR, title: t("agile.wiki.not_created"), message: planningError(cause) });
      setBusy(false);
    }
  };
  return (
    <AgileDialog title={t("agile.wiki.create")} onClose={() => !busy && onClose()}>
      <form className="flex flex-col gap-4" onSubmit={create}>
        <label className={agileField}>
          {t("agile.wiki.page_title")}
          {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens because someone asked to type */}
          <input name="name" className={agileInput} required maxLength={255} autoFocus />
        </label>
        <label className={agileField}>
          {t("agile.wiki.address")}
          <input
            name="slug"
            className={agileInput}
            placeholder="getting-started"
            pattern="[\-a-zA-Z0-9_]+"
            maxLength={255}
          />
          <span className={agileHint}>{t("agile.wiki.address_hint")}</span>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="xl" disabled={busy} onClick={onClose}>
            {t("agile.workbench.cancel")}
          </Button>
          <Button type="submit" variant="primary" size="xl" loading={busy}>
            {t("agile.wiki.create")}
          </Button>
        </div>
      </form>
    </AgileDialog>
  );
}
