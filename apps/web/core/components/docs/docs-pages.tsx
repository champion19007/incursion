/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { Link, useSearchParams } from "react-router";
import { FileText, Globe2, Lock } from "lucide-react";
import type { TPage } from "@plane/types";
import { calculateTimeAgo, cn } from "@plane/utils";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { DOCS_TABS, docsForTab, docsTabOf } from "./docs-data";
import { NewDocMenu } from "./new-doc-menu";
import { docHref, useWorkspaceDocs } from "./use-workspace-docs";

function PageShell({ title, purpose, children }: { title: string; purpose: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-6 overflow-y-auto px-6 py-8">
      <div>
        <h1 className="text-20 font-semibold text-primary">{title}</h1>
        <p className="mt-1 text-13 text-tertiary">{purpose}</p>
      </div>
      {children}
    </div>
  );
}

function Empty({ text, workspaceSlug }: { text: string; workspaceSlug: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-subtle py-14 text-center">
      <FileText className="size-8 text-placeholder" />
      <p className="text-13 text-tertiary">{text}</p>
      <div className="w-40">
        <NewDocMenu workspaceSlug={workspaceSlug} />
      </div>
    </div>
  );
}

/** Docs > Home: the docs you touched last, as cards. */
export const DocsHome = observer(function DocsHome({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: docs, isLoading } = useWorkspaceDocs(workspaceSlug);
  const { data: me } = useUser();
  const { getProjectById } = useProject();
  const recent = docsForTab(docs ?? [], "recent", me?.id).slice(0, 9);

  return (
    <PageShell title="Docs" purpose="Every page you write in any project, in one place. Pick up where you left off.">
      <section className="flex flex-col gap-3">
        <h2 className="text-14 font-semibold text-primary">Recent</h2>
        {!isLoading && recent.length === 0 && (
          <Empty text="No docs yet. Write the first one in any project." workspaceSlug={workspaceSlug} />
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {recent.map((doc) => (
            <Link
              key={doc.id}
              to={docHref(workspaceSlug, doc)}
              className="flex flex-col gap-2 rounded-lg border border-subtle bg-layer-1 p-4 hover:border-strong"
            >
              <FileText className="size-4 text-tertiary" />
              <p className="truncate text-14 font-medium text-primary">{doc.name || "Untitled"}</p>
              <p className="text-12 text-tertiary">
                {getProjectById(doc.project_ids?.[0])?.name ?? "Project"} · edited{" "}
                {calculateTimeAgo(doc.updated_at ?? null)}
              </p>
            </Link>
          ))}
        </div>
      </section>
    </PageShell>
  );
});

/** Docs > Library: every doc as a table, in tabs (All, Recent, Favorites, Shared, Private, Archived). */
export const DocsLibrary = observer(function DocsLibrary({ workspaceSlug }: { workspaceSlug: string }) {
  const [params, setParams] = useSearchParams();
  const tab = docsTabOf(params.get("tab"));
  const { data: docs, isLoading } = useWorkspaceDocs(workspaceSlug);
  const { data: me } = useUser();
  const { getProjectById } = useProject();
  const {
    workspace: { getWorkspaceMemberDetails },
  } = useMember();
  const shown = docsForTab(docs ?? [], tab, me?.id);
  const archive = tab === "archived";

  return (
    <PageShell
      title={archive ? "Archive" : "Library"}
      purpose={
        archive
          ? "Archived docs are out of the way but kept. Open one to restore it."
          : "Every doc in your projects. A project is its collection."
      }
    >
      <div className="flex flex-wrap gap-1 border-b border-subtle">
        {DOCS_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setParams(item.key === "all" ? {} : { tab: item.key })}
            className={cn("-mb-px border-b-2 px-3 py-2 text-13 font-medium", {
              "border-accent-strong text-primary": tab === item.key,
              "border-transparent text-tertiary hover:text-secondary": tab !== item.key,
            })}
          >
            {item.label}
          </button>
        ))}
      </div>
      {!isLoading && shown.length === 0 ? (
        <Empty text={archive ? "Nothing archived." : "No docs here yet."} workspaceSlug={workspaceSlug} />
      ) : (
        <table className="w-full text-left text-13">
          <thead className="text-12 text-tertiary">
            <tr className="border-b border-subtle">
              <th className="py-2 font-medium">Name</th>
              <th className="py-2 font-medium">Collection</th>
              <th className="py-2 font-medium">Owner</th>
              <th className="py-2 font-medium">Access</th>
              <th className="py-2 text-right font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((doc: TPage) => (
              <tr key={doc.id} className="border-b border-subtle hover:bg-layer-transparent-hover">
                <td className="py-2">
                  <Link to={docHref(workspaceSlug, doc)} className="flex items-center gap-2 font-medium text-primary">
                    <FileText className="size-4 flex-shrink-0 text-tertiary" />
                    <span className="truncate">{doc.name || "Untitled"}</span>
                  </Link>
                </td>
                <td className="py-2 text-secondary">{getProjectById(doc.project_ids?.[0])?.name ?? "-"}</td>
                <td className="py-2 text-secondary">
                  {getWorkspaceMemberDetails(doc.owned_by ?? "")?.member?.display_name ?? "-"}
                </td>
                <td className="py-2 text-secondary">
                  <span className="flex items-center gap-1">
                    {doc.access === 1 ? <Lock className="size-3.5" /> : <Globe2 className="size-3.5" />}
                    {doc.access === 1 ? "Private" : "Project"}
                  </span>
                </td>
                <td className="py-2 text-right text-tertiary">{calculateTimeAgo(doc.updated_at ?? null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PageShell>
  );
});
