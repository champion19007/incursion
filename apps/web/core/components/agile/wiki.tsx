import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { observer } from "mobx-react";
import useSWR from "swr";
import { RichTextEditor } from "@/components/editor/rich-text";
import { planningError } from "@/components/planning/styles";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { agileService } from "@/services/agile.service";
import { AgileDialog, EmptyState } from "./primitives";
import { WikiLinks } from "./wiki-links";

export const AgileWiki = observer(function AgileWiki({
  workspaceSlug,
  projectId,
}: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const selected = params.get("wiki") || "";
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { getWorkspaceBySlug } = useWorkspace();
  const workspace = getWorkspaceBySlug(workspaceSlug);
  const pages = useSWR(["agile-wiki", workspaceSlug, projectId, page, search], () =>
    agileService.wiki(workspaceSlug, projectId, { page, search })
  );
  const detail = useSWR(selected ? ["agile-wiki-detail", workspaceSlug, projectId, selected] : null, () =>
    agileService.wiki(workspaceSlug, projectId, { slug: selected })
  );
  const current = detail.data?.results[0];
  return (
    <section aria-label={t("agile.wiki.label")}>
      <div className="qa-section-heading mt-3">
        <h2>{t("agile.wiki.label")}</h2>
        <button
          className="qa-button"
          type="button"
          onClick={() => {
            setError("");
            setCreating(true);
          }}
        >
          {t("agile.wiki.new_page")}
        </button>
      </div>
      <div className="qa-wiki-layout">
        <aside className="min-w-0">
          <WikiLinks workspaceSlug={workspaceSlug} projectId={projectId} />
          <label className="qa-field mt-4">
            <span className="sr-only">{t("agile.wiki.search_label")}</span>
            <input
              className="qa-input"
              type="search"
              value={search}
              placeholder={t("agile.wiki.search_placeholder")}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
          {pages.isLoading && (
            <p className="py-4 text-12" role="status">
              {t("agile.wiki.loading_pages")}
            </p>
          )}
          {pages.error && (
            <div role="alert" className="mt-3 space-y-2">
              <p className="text-13 text-secondary">{planningError(pages.error)}</p>
              <button className="qa-button" onClick={() => void pages.mutate()}>
                {t("agile.wiki.retry_pages")}
              </button>
            </div>
          )}
          <nav className="mt-3" aria-label={t("agile.wiki.pages_label")}>
            {pages.data?.results.map((value) => (
              <button
                key={value.id}
                type="button"
                className="qa-wiki-link"
                aria-current={selected === (value.slug || value.id) ? "page" : undefined}
                onClick={() => setParams({ wiki: value.slug || value.id })}
              >
                {value.name || t("agile.wiki.untitled")}
              </button>
            ))}
          </nav>
          {pages.data?.count === 0 && <p className="py-4 text-12 text-secondary">{t("agile.wiki.no_matches")}</p>}
          {(page > 1 || pages.data?.next_page) && (
            <div className="qa-pagination">
              <button className="qa-button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>
                {t("agile.wiki.previous")}
              </button>
              <button
                className="qa-button"
                disabled={!pages.data?.next_page}
                onClick={() => setPage((value) => value + 1)}
              >
                {t("agile.wiki.next")}
              </button>
            </div>
          )}
        </aside>
        <article className="min-w-0 py-5">
          {!selected && <EmptyState title={t("agile.wiki.home_title")}>{t("agile.wiki.home_body")}</EmptyState>}
          {detail.isLoading && (
            <p role="status" className="qa-empty">
              {t("agile.wiki.loading_page")}
            </p>
          )}
          {detail.error && (
            <p role="alert">
              Could not load this page.{" "}
              <button className="qa-button" onClick={() => void detail.mutate()}>
                {t("agile.wiki.retry")}
              </button>
            </p>
          )}
          {selected && detail.data && !current && (
            <EmptyState title={t("agile.wiki.not_found_title")}>{t("agile.wiki.not_found_body")}</EmptyState>
          )}
          {current && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-18 font-semibold">{current.name || t("agile.wiki.untitled")}</h3>
                <Link className="qa-button" to={`/${workspaceSlug}/projects/${projectId}/pages/${current.id}`}>
                  {t("agile.wiki.open_editor")}
                </Link>
              </div>
              <p className="my-4 text-12 text-secondary">Updated {new Date(current.updated_at).toLocaleString()}</p>
              {workspace && (
                <RichTextEditor
                  key={`${current.id}-${current.updated_at}`}
                  editable={false}
                  id={`wiki-preview-${current.id}`}
                  initialValue={current.html || "<p></p>"}
                  workspaceSlug={workspaceSlug}
                  workspaceId={workspace.id}
                  projectId={projectId}
                  containerClassName="min-h-48"
                />
              )}
              <details className="mt-6 border-t border-subtle pt-3">
                <summary className="min-h-8 cursor-pointer text-12 text-secondary">{t("agile.wiki.address")}</summary>
                <form
                  className="mt-2 flex flex-wrap gap-2"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    setBusy(true);
                    setError("");
                    try {
                      const slug = String(data.get("slug"));
                      await agileService.renameWiki(workspaceSlug, projectId, current.id, slug);
                      setParams({ wiki: slug });
                      await pages.mutate();
                    } catch (cause) {
                      setError(planningError(cause));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <input
                    name="slug"
                    aria-label={t("agile.wiki.address")}
                    className="qa-input max-w-sm"
                    defaultValue={current.slug || ""}
                    required
                    pattern="[-a-zA-Z0-9_]+"
                    maxLength={255}
                  />
                  <button type="submit" className="qa-button" disabled={busy}>
                    {t("agile.wiki.save_address")}
                  </button>
                </form>
              </details>
            </>
          )}
          {error && !creating && (
            <p className="qa-blocked mt-3 text-13" role="alert">
              {error}
            </p>
          )}
        </article>
      </div>
      {creating && (
        <AgileDialog
          title={t("agile.wiki.create")}
          onClose={() => {
            if (!busy) setCreating(false);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              setBusy(true);
              setError("");
              try {
                const created = await agileService.createWiki(
                  workspaceSlug,
                  projectId,
                  String(data.get("name")),
                  String(data.get("slug"))
                );
                setCreating(false);
                setParams({ wiki: created.slug || created.id });
                await pages.mutate();
              } catch (cause) {
                setError(planningError(cause));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="qa-field">
              {t("agile.wiki.page_title")}
              <input name="name" className="qa-input" required maxLength={255} />
            </label>
            <label className="qa-field">
              {t("agile.wiki.address")}
              <input
                name="slug"
                className="qa-input"
                placeholder="getting-started"
                pattern="[-a-zA-Z0-9_]+"
                maxLength={255}
              />
              <span className="text-12 text-secondary">{t("agile.wiki.address_hint")}</span>
            </label>
            {error && (
              <p role="alert" className="qa-blocked text-13">
                {error}
              </p>
            )}
            <button type="submit" className="qa-button qa-button-primary" disabled={busy}>
              {busy ? t("agile.workbench.creating") : t("agile.wiki.create")}
            </button>
          </form>
        </AgileDialog>
      )}
    </section>
  );
});
