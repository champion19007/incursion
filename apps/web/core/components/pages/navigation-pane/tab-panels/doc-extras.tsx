/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// A doc's comments and analytics (server: apps/edge workspace/page-extras.ts). Read and written
// straight from the server, like Objectives: these are not in the synced local copy.

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { Eye, MessageSquare, Trash2, Users } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Avatar } from "@incursion/ui";
import { calculateTimeAgo, cn, getFileURL } from "@incursion/utils";
import { useMember } from "@/hooks/store/use-member";
import { useUser } from "@/hooks/store/user";
import type { TPageInstance } from "@/store/pages/base-page";

export type TDocExtras = {
  can_edit: boolean;
  following: boolean;
  comments: { id: string; body: string; created_by: string; created_at: number }[];
  published: { anchor: string; published_at: number } | null;
  views: { total: number; unique: number; viewers: { user_id: string; views: number; last_viewed_at: number }[] };
  contributors: { user_id: string; last_edited_at: number }[];
  nested_pages: number;
};

/** Calls the server; throws the server's error code so toasts can show it. */
export const docApi = async (path: string, method = "GET", body?: unknown) => {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (response.status === 204) return {};
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(data.error ?? response.status));
  return data;
};

/** The address of a doc on the server. */
export const docPath = (workspaceSlug: string, pageId: string) =>
  `/api/workspaces/${encodeURIComponent(workspaceSlug)}/pages/${pageId}`;

/** Says that something about a doc went wrong, and why. */
export const showDocError = (title: string, error: unknown) =>
  setToast({ type: TOAST_TYPE.ERROR, title, message: (error as Error).message });

/** The doc's comments, readers, followers and public link; one fetch shared by the header and pane. */
export const useDocExtras = (pageId: string | undefined) => {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const path = pageId ? docPath(slug, pageId) : null;
  const swr = useSWR(path ? ["doc-extras", path] : null, async () => (await docApi(`${path}/extras`)) as TDocExtras, {
    revalidateOnFocus: true,
  });
  return { ...swr, path, workspaceSlug: slug };
};

const ago = (seconds: number) => `${calculateTimeAgo(new Date(seconds * 1000).toISOString())}`;

const Person = observer(function Person(props: { userId: string; note: string; badge?: string }) {
  const { getUserDetails } = useMember();
  const user = getUserDetails(props.userId);
  return (
    <div className="flex items-center gap-2 py-1.5 text-13">
      <Avatar src={getFileURL(user?.avatar_url ?? "")} name={user?.display_name} size="sm" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium text-primary">{user?.display_name ?? "Former member"}</span>
        {props.badge && (
          <span className="ml-1.5 rounded-sm bg-layer-2 px-1 py-0.5 text-11 text-secondary">{props.badge}</span>
        )}
        <span className="ml-1.5 text-tertiary">{props.note}</span>
      </span>
    </div>
  );
});

export const PageNavigationPaneCommentsTabPanel = observer(function PageNavigationPaneCommentsTabPanel(props: {
  page: TPageInstance;
}) {
  const { page } = props;
  const { data: currentUser } = useUser();
  const { data, mutate, path, isLoading } = useDocExtras(page.id);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const archived = !!page.archived_at;

  const send = async () => {
    if (!path || !draft.trim()) return;
    setSending(true);
    try {
      await docApi(`${path}/comments`, "POST", { body: draft });
      setDraft("");
      await mutate();
    } catch (error) {
      showDocError("Comment not added", error);
    } finally {
      setSending(false);
    }
  };

  const remove = async (commentId: string) => {
    if (!path) return;
    try {
      await docApi(`${path}/comments/${commentId}`, "DELETE");
      await mutate();
    } catch (error) {
      showDocError("Comment not deleted", error);
    }
  };

  return (
    <div className="flex h-full flex-col px-4">
      <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
        {!isLoading && data?.comments.length === 0 && (
          <div className="grid place-items-center gap-1 py-10 text-center">
            <MessageSquare className="size-5 text-tertiary" />
            <p className="text-13 font-medium text-primary">No comments yet</p>
            <p className="text-12 text-tertiary">Ask a question or leave feedback for the writers.</p>
          </div>
        )}
        {data?.comments.map((comment) => (
          <div key={comment.id} className="group rounded-md border border-subtle bg-surface-2 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <Person userId={comment.created_by} note={ago(comment.created_at)} />
              {comment.created_by === currentUser?.id && (
                <button
                  type="button"
                  aria-label="Delete comment"
                  className="text-tertiary opacity-0 group-hover:opacity-100 hover:text-danger-primary focus:opacity-100"
                  onClick={() => void remove(comment.id)}
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1 text-13 break-words whitespace-pre-wrap text-secondary">{comment.body}</p>
          </div>
        ))}
      </div>
      {!archived && (
        <form
          className="border-t border-subtle py-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
            }}
            maxLength={5000}
            rows={3}
            placeholder="Add a comment"
            aria-label="Add a comment"
            className="w-full resize-none rounded-md border border-subtle bg-surface-1 px-2.5 py-2 text-13 outline-none focus:border-accent-strong"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-11 text-tertiary">Ctrl + Enter to send</span>
            <Button type="submit" size="sm" variant="primary" disabled={!draft.trim()} loading={sending}>
              Comment
            </Button>
          </div>
        </form>
      )}
    </div>
  );
});

function Stat(props: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-subtle bg-surface-2 px-3 py-2">
      <p className="text-11 text-tertiary">{props.label}</p>
      <p className="text-18 font-semibold text-primary">{props.value}</p>
    </div>
  );
}

export const PageNavigationPaneAnalyticsTabPanel = observer(function PageNavigationPaneAnalyticsTabPanel(props: {
  page: TPageInstance;
}) {
  const { page } = props;
  const { data } = useDocExtras(page.id);
  const [tab, setTab] = useState<"overview" | "viewers">("overview");
  const [search, setSearch] = useState("");
  const { getUserDetails } = useMember();
  const viewers = (data?.views.viewers ?? []).filter((viewer) =>
    (getUserDetails(viewer.user_id)?.display_name ?? "").toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="flex h-full flex-col px-4">
      <div className="mt-4 flex gap-1 rounded-md bg-layer-1 p-0.5 text-12">
        {(["overview", "viewers"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 rounded-sm py-1 capitalize",
              tab === key ? "shadow-sm bg-surface-1 font-medium text-primary" : "text-secondary"
            )}
          >
            {key}
          </button>
        ))}
      </div>
      <div className="mt-3 flex-1 overflow-y-auto">
        {tab === "overview" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Total views" value={data?.views.total ?? 0} />
              <Stat label="Unique viewers" value={data?.views.unique ?? 0} />
              <Stat label="Nested pages" value={data?.nested_pages ?? 0} />
              <Stat label="Comments" value={data?.comments.length ?? 0} />
            </div>
            <p className="mt-5 mb-1 flex items-center gap-1.5 text-12 font-medium text-tertiary">
              <Users className="size-3.5" /> Contributors
            </p>
            {data?.contributors.map((contributor) => (
              <Person
                key={contributor.user_id}
                userId={contributor.user_id}
                badge={contributor.user_id === page.owned_by ? "Owner" : undefined}
                note={`edited ${ago(contributor.last_edited_at)}`}
              />
            ))}
          </>
        ) : (
          <>
            <p className="flex items-center gap-1.5 text-12 text-tertiary">
              <Eye className="size-3.5" /> {data?.views.unique ?? 0} people viewed this doc
            </p>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search viewers"
              aria-label="Search viewers"
              className="mt-2 mb-1 w-full rounded-md border border-subtle bg-surface-1 px-2.5 py-1.5 text-13 outline-none focus:border-accent-strong"
            />
            {viewers.map((viewer) => (
              <Person
                key={viewer.user_id}
                userId={viewer.user_id}
                note={`viewed ${ago(viewer.last_viewed_at)}${viewer.views > 1 ? ` · ${viewer.views} times` : ""}`}
              />
            ))}
            {viewers.length === 0 && <p className="py-4 text-center text-12 text-tertiary">No viewers found.</p>}
          </>
        )}
      </div>
    </div>
  );
});
