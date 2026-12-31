/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Publish, Follow and Comments in a doc's header, and the view count.

import { useEffect } from "react";
import { mutate as refresh } from "swr";
import { observer } from "mobx-react";
import { Bell, BellOff, Globe, MessageSquare } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { IconButton } from "@incursion/propel/icon-button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Tooltip } from "@incursion/propel/tooltip";
import { CustomMenu } from "@incursion/ui";
import { copyTextToClipboard } from "@incursion/utils";
import { PAGE_NAVIGATION_PANE_TABS_QUERY_PARAM } from "@/components/pages/navigation-pane";
import { docApi, showDocError, useDocExtras } from "@/components/pages/navigation-pane/tab-panels/doc-extras";
import { useAppRouter } from "@/hooks/use-app-router";
import { useQueryParams } from "@/hooks/use-query-params";
import type { TPageInstance } from "@/store/pages/base-page";

/** Counts one view per opening of the doc (Analytics), whatever the doc's tabs do after. */
const useRecordView = (path: string | null) => {
  useEffect(() => {
    if (path) void docApi(`${path}/views`, "POST").catch(() => undefined);
  }, [path]);
};

export const PageShareControls = observer(function PageShareControls({ page }: { page: TPageInstance }) {
  const { data, mutate, path, workspaceSlug } = useDocExtras(page.id);
  const router = useAppRouter();
  const { updateQueryParams } = useQueryParams();
  useRecordView(path);

  const publicUrl = data?.published
    ? `${window.location.origin}/spaces/pages/${encodeURIComponent(workspaceSlug)}/${data.published.anchor}`
    : null;

  const setPublished = async (published: boolean) => {
    if (!path) return;
    try {
      const result = (await docApi(`${path}/publish`, "PUT", { published })) as { anchor: string | null };
      await mutate();
      if (result.anchor) {
        await copyTextToClipboard(`${window.location.origin}/spaces/pages/${workspaceSlug}/${result.anchor}`);
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: "Published",
          message: "Anyone with the link can read it. Link copied.",
        });
      } else {
        setToast({ type: TOAST_TYPE.SUCCESS, title: "Unpublished", message: "The public link no longer works." });
      }
    } catch (error) {
      const code = (error as Error).message;
      if (code === "private_page") {
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Private doc",
          message: "Make the doc public before publishing it.",
        });
      } else showDocError("Could not change publishing", error);
    }
  };

  const setFollowing = async (following: boolean) => {
    if (!path || !data) return;
    await mutate({ ...data, following }, { revalidate: false });
    try {
      await docApi(`${path}/follow`, "PUT", { following });
      void refresh(["followed-pages", workspaceSlug]);
    } catch (error) {
      await mutate();
      showDocError("Could not change following", error);
    }
  };

  const openComments = () =>
    router.push(updateQueryParams({ paramsToAdd: { [PAGE_NAVIGATION_PANE_TABS_QUERY_PARAM]: "comments" } }));

  if (!data) return null;
  const comments = data.comments.length;

  return (
    <div className="flex items-center gap-1">
      {publicUrl ? (
        <CustomMenu
          placement="bottom-end"
          customButton={
            <span className="flex h-7 items-center gap-1.5 rounded-md border border-subtle px-2 text-12 font-medium text-success-primary">
              <Globe className="size-3.5" /> <span className="max-md:hidden">Published</span>
            </span>
          }
        >
          <CustomMenu.MenuItem onClick={() => window.open(publicUrl, "_blank", "noopener")}>
            Open public page
          </CustomMenu.MenuItem>
          <CustomMenu.MenuItem
            onClick={() =>
              void copyTextToClipboard(publicUrl).then(() =>
                setToast({ type: TOAST_TYPE.SUCCESS, title: "Public link copied" })
              )
            }
          >
            Copy public link
          </CustomMenu.MenuItem>
          {data.can_edit && (
            <CustomMenu.MenuItem onClick={() => void setPublished(false)}>
              <span className="text-danger-primary">Unpublish</span>
            </CustomMenu.MenuItem>
          )}
        </CustomMenu>
      ) : (
        data.can_edit && (
          <Tooltip tooltipContent="Share a read-only copy with anyone who has the link" position="bottom">
            <Button
              variant="secondary"
              size="sm"
              prependIcon={<Globe className="size-3.5" />}
              onClick={() => void setPublished(true)}
            >
              <span className="max-md:hidden">Publish</span>
            </Button>
          </Tooltip>
        )
      )}
      <Tooltip
        tooltipContent={data.following ? "Stop following this doc" : "Find this doc under Docs > Following"}
        position="bottom"
      >
        <Button
          variant="secondary"
          size="sm"
          prependIcon={data.following ? <BellOff className="size-3.5" /> : <Bell className="size-3.5" />}
          onClick={() => void setFollowing(!data.following)}
        >
          <span className="max-md:hidden">{data.following ? "Unfollow" : "Follow"}</span>
        </Button>
      </Tooltip>
      <Tooltip
        tooltipContent={comments ? `${comments} comment${comments === 1 ? "" : "s"}` : "Comments"}
        position="bottom"
      >
        <span className="relative">
          <IconButton
            variant="ghost"
            size="lg"
            icon={MessageSquare}
            onClick={openComments}
            aria-label="Open comments"
          />
          {comments > 0 && (
            <span className="pointer-events-none absolute -top-0.5 -right-0.5 grid min-w-3.5 place-items-center rounded-full bg-accent-primary px-0.5 text-[9px] leading-3.5 text-on-accent">
              {comments}
            </span>
          )}
        </span>
      </Tooltip>
    </div>
  );
});
