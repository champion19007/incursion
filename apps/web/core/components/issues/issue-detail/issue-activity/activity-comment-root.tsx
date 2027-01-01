/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Fragment, useMemo, useState } from "react";
import { observer } from "mobx-react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { E_SORT_ORDER, TActivityFilters, EActivityFilterType } from "@incursion/constants";
import { BASE_ACTIVITY_FILTER_TYPES, filterActivityOnSelectedFilters } from "@incursion/constants";
import type { TCommentsOperations, TIssueComment } from "@incursion/types";
import { CommentCard } from "@/components/comments/card/root";
import { CommentCreate } from "@/components/comments/comment-create";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
// local imports
import { IssueActivityItem } from "./activity/activity-list";
import { IssueActivityLoader } from "./loader";

type TIssueActivityCommentRoot = {
  workspaceSlug: string;
  projectId: string;
  isIntakeIssue: boolean;
  issueId: string;
  selectedFilters: TActivityFilters[];
  activityOperations: TCommentsOperations;
  showAccessSpecifier?: boolean;
  disabled?: boolean;
  sortOrder: E_SORT_ORDER;
};

export const IssueActivityCommentRoot = observer(function IssueActivityCommentRoot(props: TIssueActivityCommentRoot) {
  const {
    workspaceSlug,
    isIntakeIssue,
    issueId,
    selectedFilters,
    activityOperations,
    showAccessSpecifier,
    projectId,
    disabled,
    sortOrder,
  } = props;
  const {
    activity: { getActivityAndCommentsByIssueId },
    comment: { getCommentById, getCommentsByIssueId },
  } = useIssueDetail();
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});
  const activityAndComments = getActivityAndCommentsByIssueId(issueId, sortOrder);

  const commentIds = getCommentsByIssueId(issueId);
  const { validCommentIds, repliesByParent } = useMemo(() => {
    const valid = new Set<string>(commentIds ?? []);
    const byParent = new Map<string, TIssueComment[]>();
    for (const cid of commentIds ?? []) {
      const item = getCommentById(cid);
      if (!item?.parent_id || !valid.has(item.parent_id)) continue;
      const bucket = byParent.get(item.parent_id);
      if (bucket) bucket.push(item);
      else byParent.set(item.parent_id, [item]);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    }
    return { validCommentIds: valid, repliesByParent: byParent };
  }, [commentIds, getCommentById]);

  if (!activityAndComments) return <IssueActivityLoader />;

  if (activityAndComments.length <= 0) return null;

  const filteredActivityAndComments = filterActivityOnSelectedFilters(activityAndComments, selectedFilters).filter(
    (entry) => {
      if (entry.activity_type !== "COMMENT") return true;
      const comment = getCommentById(entry.id);
      return !(comment?.parent_id && validCommentIds.has(comment.parent_id));
    }
  );

  return (
    <div>
      {filteredActivityAndComments.map((activityComment, index) => {
        const comment = getCommentById(activityComment.id);
        const ends = index === 0 ? "top" : index === filteredActivityAndComments.length - 1 ? "bottom" : undefined;
        if (activityComment.activity_type === "COMMENT" && comment) {
          const replies = repliesByParent.get(comment.id) ?? [];
          const isReplying = replyingToId === comment.id && !disabled;
          const isExpanded = expandedThreads[comment.id] ?? replies.length <= 3;

          return (
            <Fragment key={activityComment.id}>
              <CommentCard
                workspaceSlug={workspaceSlug}
                entityId={issueId}
                comment={comment}
                activityOperations={activityOperations}
                ends={ends}
                showAccessSpecifier={!!showAccessSpecifier}
                showCopyLinkOption={!isIntakeIssue}
                disabled={disabled}
                projectId={projectId}
                enableReplies={!disabled}
                onReply={() => setReplyingToId((cur) => (cur === comment.id ? null : comment.id))}
              />
              {(replies.length > 0 || isReplying) && (
                <div className="mb-3 ml-4 space-y-2.5 border-l-2 border-subtle pl-3 sm:ml-7">
                  {replies.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedThreads((prev) => ({ ...prev, [comment.id]: !isExpanded }))}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-11 font-medium text-accent-primary hover:bg-accent-subtle"
                    >
                      {isExpanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                      {replies.length} {replies.length === 1 ? "reply" : "replies"}
                    </button>
                  )}
                  {isExpanded &&
                    replies.map((reply) => (
                      <CommentCard
                        key={reply.id}
                        workspaceSlug={workspaceSlug}
                        entityId={issueId}
                        comment={reply}
                        activityOperations={activityOperations}
                        ends={undefined}
                        showAccessSpecifier={!!showAccessSpecifier}
                        showCopyLinkOption={!isIntakeIssue}
                        disabled={disabled}
                        projectId={projectId}
                        enableReplies={false}
                      />
                    ))}
                  {isReplying && (
                    <CommentCreate
                      workspaceSlug={workspaceSlug}
                      entityId={issueId}
                      activityOperations={activityOperations}
                      parentId={comment.id}
                      showToolbarInitially
                      projectId={projectId}
                      onCancel={() => setReplyingToId(null)}
                      onSubmitCallback={() => {
                        setReplyingToId(null);
                        setExpandedThreads((prev) => ({ ...prev, [comment.id]: true }));
                      }}
                    />
                  )}
                </div>
              )}
            </Fragment>
          );
        }
        return BASE_ACTIVITY_FILTER_TYPES.includes(activityComment.activity_type as EActivityFilterType) ? (
          <IssueActivityItem key={activityComment.id} activityId={activityComment.id} ends={ends} />
        ) : null;
      })}
    </div>
  );
});
