/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef } from "react";
import { observer } from "mobx-react";
import { CodeXml } from "lucide-react";
import { usePlatformOS } from "@incursion/hooks";
import { useTranslation } from "@incursion/i18n";
import { CopyLinkIcon } from "@incursion/propel/icons";
import { getIconButtonStyling, IconButton } from "@incursion/propel/icon-button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { Tooltip } from "@incursion/propel/tooltip";
import { EIssuesStoreType } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
import { generateWorkItemLink, copyTextToClipboard } from "@incursion/utils";
import { useItemAgent } from "@/components/agent/item-agent";
import { codeTask, OUTSIDE_AGENTS, outsideTask } from "@/components/agent/tasks";
import type { TTask } from "@/components/agent/workbench";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
// local imports
import { WorkItemDetailQuickActions } from "../issue-layouts/quick-action-dropdowns";
import { IssueSubscription } from "./subscription";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
};

export const IssueDetailQuickActions = observer(function IssueDetailQuickActions(props: Props) {
  const { workspaceSlug, projectId, issueId } = props;
  const { t } = useTranslation();

  // ref
  const parentRef = useRef<HTMLDivElement>(null);

  // router
  const router = useAppRouter();

  // hooks
  const { data: currentUser } = useUser();
  const { isMobile } = usePlatformOS();
  const agent = useItemAgent(workspaceSlug, issueId);
  const { getProjectIdentifierById } = useProject();
  const {
    issue: { getIssueById },
    removeIssue,
    archiveIssue,
  } = useIssueDetail();
  const {
    issues: { restoreIssue },
  } = useIssues(EIssuesStoreType.ARCHIVED);
  const {
    issues: { removeIssue: removeArchivedIssue },
  } = useIssues(EIssuesStoreType.ARCHIVED);

  // derived values
  const issue = getIssueById(issueId);
  if (!issue) return <></>;

  const projectIdentifier = getProjectIdentifierById(projectId);
  const itemKey = `${projectIdentifier}-${issue?.sequence_id}`;
  const hand = ({ message }: TTask) => void agent.say({ message });

  const workItemLink = generateWorkItemLink({
    workspaceSlug: workspaceSlug,
    projectId,
    issueId,
    projectIdentifier,
    sequenceId: issue?.sequence_id,
  });

  // handlers
  const handleCopyText = async () => {
    try {
      const originURL = typeof window !== "undefined" && window.location.origin ? window.location.origin : "";
      await copyTextToClipboard(`${originURL}${workItemLink}`);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: t("common.link_copied"),
        message: t("common.copied_to_clipboard"),
      });
    } catch (_error) {
      setToast({
        title: t("toast.error"),
        type: TOAST_TYPE.ERROR,
      });
    }
  };

  const handleDeleteIssue = async () => {
    try {
      const deleteIssue = issue?.archived_at ? removeArchivedIssue : removeIssue;
      const redirectionPath = issue?.archived_at
        ? `/${workspaceSlug}/projects/${projectId}/archives/issues`
        : `/${workspaceSlug}/projects/${projectId}/issues`;

      await deleteIssue(workspaceSlug, projectId, issueId);
      router.push(redirectionPath);
    } catch (_error) {
      setToast({
        title: t("toast.error"),
        type: TOAST_TYPE.ERROR,
        message: t("entity.delete.failed", { entity: t("issue.label", { count: 1 }) }),
      });
    }
  };

  const handleArchiveIssue = async () => {
    try {
      await archiveIssue(workspaceSlug, projectId, issueId);
      router.push(`/${workspaceSlug}/projects/${projectId}/issues`);
    } catch (_error) {
      setToast({
        title: t("toast.error"),
        type: TOAST_TYPE.ERROR,
        message: t("issue.archive.failed.message"),
      });
    }
  };

  const handleRestore = async () => {
    if (!workspaceSlug || !projectId || !issueId) return;
    try {
      await restoreIssue(workspaceSlug.toString(), projectId.toString(), issueId.toString());
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: t("issue.restore.success.title"),
        message: t("issue.restore.success.message"),
      });
      router.push(workItemLink);
    } catch (_error) {
      setToast({
        title: t("toast.error"),
        type: TOAST_TYPE.ERROR,
        message: t("issue.restore.failed.message"),
      });
    }
  };

  return (
    <>
      <div className="flex flex-shrink-0 items-center justify-end">
        <div className="flex flex-wrap items-center gap-2">
          {currentUser && !issue?.archived_at && (
            <IssueSubscription workspaceSlug={workspaceSlug} projectId={projectId} issueId={issueId} />
          )}
          <div className="flex flex-wrap items-center gap-2 text-tertiary">
            {/* For people who set the agent up for code; everyone else finds it on the AI agent page. */}
            {!issue.archived_at &&
              agent.isReady &&
              agent.providers?.some(({ id, hint }) => id === "github" && hint) && (
                <CustomMenu
                  placement="bottom-end"
                  closeOnSelect
                  ariaLabel="Have the code written"
                  customButtonClassName={getIconButtonStyling("secondary", "lg")}
                  customButton={<CodeXml className="size-4" aria-hidden />}
                >
                  <CustomMenu.MenuItem onClick={() => hand(codeTask(itemKey))}>Write the code here</CustomMenu.MenuItem>
                  {OUTSIDE_AGENTS.map((other) => (
                    <CustomMenu.MenuItem key={other} onClick={() => hand(outsideTask(itemKey, other))}>
                      Hand it to {other}
                    </CustomMenu.MenuItem>
                  ))}
                </CustomMenu>
              )}
            <Tooltip tooltipContent={t("common.actions.copy_link")} isMobile={isMobile}>
              <IconButton
                variant="secondary"
                size="lg"
                aria-label={t("common.actions.copy_link")}
                onClick={handleCopyText}
                icon={CopyLinkIcon}
              />
            </Tooltip>
            <WorkItemDetailQuickActions
              parentRef={parentRef}
              issue={issue}
              handleDelete={handleDeleteIssue}
              handleArchive={handleArchiveIssue}
              handleRestore={handleRestore}
            />
          </div>
        </div>
      </div>
    </>
  );
});
