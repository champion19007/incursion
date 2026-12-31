/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// icons
import {
  TagIcon,
  CopyPlus,
  Calendar,
  Link2Icon,
  Users2Icon,
  ArchiveIcon,
  PaperclipIcon,
  TriangleIcon,
  LayoutGridIcon,
  SignalMediumIcon,
  MessageSquareIcon,
  UsersIcon,
} from "lucide-react";
import {
  BlockedIcon,
  BlockerIcon,
  CycleIcon,
  EpicIcon,
  IntakeIcon,
  ModuleIcon,
  RelatedIcon,
  WorkItemsIcon,
} from "@incursion/propel/icons";
import { usePlatformOS } from "@incursion/hooks";
import { Tooltip } from "@incursion/propel/tooltip";
import type { IIssueActivity } from "@incursion/types";
import { renderFormattedDate, generateWorkItemLink, capitalizeFirstLetter } from "@incursion/utils";
// helpers
import { useLabel } from "@/hooks/store/use-label";

export function IssueLink({ activity }: { activity: IIssueActivity }) {
  // router params
  const { workspaceSlug } = useParams();
  const { isMobile } = usePlatformOS();

  const workItemLink = generateWorkItemLink({
    workspaceSlug: workspaceSlug?.toString() ?? activity.workspace_detail?.slug,
    projectId: activity?.project,
    issueId: activity?.issue,
    projectIdentifier: activity?.project_detail?.identifier,
    sequenceId: activity?.issue_detail?.sequence_id,
  });

  return (
    <Tooltip
      tooltipContent={activity?.issue_detail ? activity.issue_detail.name : "This work item has been deleted"}
      isMobile={isMobile}
    >
      {activity?.issue_detail ? (
        <a
          aria-disabled={activity.issue === null}
          href={workItemLink}
          target={activity.issue === null ? "_self" : "_blank"}
          rel={activity.issue === null ? "" : "noopener noreferrer"}
          className="inline items-center gap-1 font-medium text-primary hover:underline"
        >
          <span className="whitespace-nowrap">{`${activity.project_detail.identifier}-${activity.issue_detail.sequence_id}`}</span>{" "}
          <span className="font-regular break-all">{activity.issue_detail?.name}</span>
        </a>
      ) : (
        <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-primary">
          {" a work item"}{" "}
        </span>
      )}
    </Tooltip>
  );
}

function UserLink({ activity }: { activity: IIssueActivity }) {
  // router params
  const { workspaceSlug } = useParams();

  return (
    <a
      href={`/${workspaceSlug ?? activity.workspace_detail?.slug}/profile/${
        activity.new_identifier ?? activity.old_identifier
      }`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center font-medium text-primary hover:underline"
    >
      {activity.new_value && activity.new_value !== "" ? activity.new_value : activity.old_value}
    </a>
  );
}

const LabelPill = observer(function LabelPill({ labelId, workspaceSlug }: { labelId: string; workspaceSlug: string }) {
  // store hooks
  const { workspaceLabels, fetchWorkspaceLabels } = useLabel();

  useEffect(() => {
    if (!workspaceLabels) fetchWorkspaceLabels(workspaceSlug);
  }, [fetchWorkspaceLabels, workspaceLabels, workspaceSlug]);

  return (
    <span
      className="h-1.5 w-1.5 flex-shrink-0 rounded-full"
      style={{
        backgroundColor: workspaceLabels?.find((l) => l.id === labelId)?.color ?? "#000000",
      }}
      aria-hidden="true"
    />
  );
});

/** " to ABC-12 Title" at the end of a message, on pages that show more than one work item. */
function WorkItemPart({ word, activity, shown }: { word: string; activity: IIssueActivity; shown: boolean }) {
  if (!shown) return null;
  return (
    <>
      {" "}
      {word} <IssueLink activity={activity} />
    </>
  );
}

/** The work item a message is about: named where the page shows several, "this work item" on its own page. */
function Subject({ activity, shown }: { activity: IIssueActivity; shown: boolean }) {
  return shown ? <IssueLink activity={activity} /> : "this work item";
}

/** The other work item in a message, such as a parent or a duplicate. */
function Name({ children }: { children: React.ReactNode }) {
  return <span className="font-medium whitespace-nowrap text-primary">{children}</span>;
}

/** The word "link", opening the web address that was added to a work item. */
function AddedLink({ href }: { href: string | null | undefined }) {
  return (
    <a
      href={`${href}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
    >
      link
    </a>
  );
}

/** Opens the iteration or module a work item was put in ("new") or taken out of ("old"). */
function GroupLink({
  kind,
  value,
  activity,
  workspaceSlug,
}: {
  kind: "cycles" | "modules";
  value: "new" | "old";
  activity: IIssueActivity;
  workspaceSlug: string;
}) {
  return (
    <a
      href={`/${workspaceSlug}/projects/${activity.project}/${kind}/${activity[`${value}_identifier`]}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline items-center gap-1 font-medium text-primary hover:underline"
    >
      <span className="break-all">{activity[`${value}_value`]}</span>
    </a>
  );
}

const inboxActivityMessage = {
  declined: {
    showIssue: "declined work item",
    noIssue: "declined this work item from intake.",
  },
  snoozed: {
    showIssue: "snoozed work item",
    noIssue: "snoozed this work item.",
  },
  accepted: {
    showIssue: "accepted work item",
    noIssue: "accepted this work item from intake.",
  },
  markedDuplicate: {
    showIssue: "declined work item",
    noIssue: "declined this work item from intake by marking a duplicate work item.",
  },
};

const getInboxUserActivityMessage = (activity: IIssueActivity, showIssue: boolean) => {
  switch (activity.verb) {
    case "-1":
      return showIssue ? inboxActivityMessage.declined.showIssue : inboxActivityMessage.declined.noIssue;
    case "0":
      return showIssue ? inboxActivityMessage.snoozed.showIssue : inboxActivityMessage.snoozed.noIssue;
    case "1":
      return showIssue ? inboxActivityMessage.accepted.showIssue : inboxActivityMessage.accepted.noIssue;
    case "2":
      return showIssue ? inboxActivityMessage.markedDuplicate.showIssue : inboxActivityMessage.markedDuplicate.noIssue;
    default:
      return "updated intake work item status.";
  }
};

/** One entry per field that can change: the sentence for the change and its icon. Add a field here to give it a message. */
const activityDetails: {
  [key: string]: {
    message: (activity: IIssueActivity, showIssue: boolean, workspaceSlug: string) => React.ReactNode;
    icon: React.ReactNode;
  };
} = {
  assignees: {
    message: (activity, showIssue) => {
      if (activity.old_value === "")
        return (
          <>
            added a new assignee <UserLink activity={activity} />
            <WorkItemPart word="to" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            removed the assignee <UserLink activity={activity} />
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <Users2Icon size={12} className="text-secondary" aria-hidden="true" />,
  },
  archived_at: {
    message: (activity) => {
      if (activity.new_value === "restore")
        return (
          <>
            restored <IssueLink activity={activity} />
          </>
        );
      else
        return (
          <>
            archived <IssueLink activity={activity} />
          </>
        );
    },
    icon: <ArchiveIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  attachment: {
    message: (activity, showIssue) => {
      if (activity.verb === "created")
        return (
          <>
            uploaded a new attachment
            <WorkItemPart word="to" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            removed an attachment
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <PaperclipIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  description: {
    message: (activity, showIssue) => (
      <>
        updated the description
        <WorkItemPart word="of" activity={activity} shown={showIssue} />
      </>
    ),
    icon: <MessageSquareIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  estimate_point: {
    message: (activity, showIssue) => {
      if (!activity.new_value)
        return (
          <>
            removed the estimate point
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            set the estimate point to {activity.new_value}
            <WorkItemPart word="for" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <TriangleIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  issue: {
    message: (activity) => {
      if (activity.verb === "created")
        return (
          <>
            created <IssueLink activity={activity} />
          </>
        );
      else if (activity.verb === "converted")
        return (
          <>
            converted <IssueLink activity={activity} /> to an epic
          </>
        );
      else
        return (
          <>
            deleted <IssueLink activity={activity} />
          </>
        );
    },
    icon: <WorkItemsIcon width={12} height={12} className="text-secondary" aria-hidden="true" />,
  },
  epic: {
    message: (activity) => {
      if (activity.verb === "created")
        return (
          <>
            created <IssueLink activity={activity} />
          </>
        );
      else if (activity.verb === "converted")
        return (
          <>
            converted <IssueLink activity={activity} /> to a work item
          </>
        );
      else
        return (
          <>
            deleted <IssueLink activity={activity} />
          </>
        );
    },
    icon: <EpicIcon width={12} height={12} className="text-secondary" aria-hidden="true" />,
  },
  labels: {
    message: (activity, showIssue, workspaceSlug) => {
      if (activity.old_value === "")
        return (
          <span className="overflow-hidden">
            added a new label{" "}
            <span className="inline-flex items-center gap-2 rounded-full border border-strong px-2 py-0.5 text-11">
              <LabelPill labelId={activity.new_identifier ?? ""} workspaceSlug={workspaceSlug} />
              <span className="line-clamp-1 flex-shrink font-medium break-all text-primary">{activity.new_value}</span>
            </span>
            {showIssue && (
              <span className="">
                {" "}
                to <IssueLink activity={activity} />
              </span>
            )}
          </span>
        );
      else
        return (
          <>
            removed the label{" "}
            <span className="inline-flex items-center gap-2 rounded-full border border-strong px-2 py-0.5 text-11">
              <LabelPill labelId={activity.old_identifier ?? ""} workspaceSlug={workspaceSlug} />
              <span className="line-clamp-1 flex-shrink font-medium break-all text-primary">{activity.old_value}</span>
            </span>
            {showIssue && (
              <span>
                {" "}
                from <IssueLink activity={activity} />
              </span>
            )}
          </>
        );
    },
    icon: <TagIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  link: {
    message: (activity, showIssue) => {
      if (activity.verb === "created")
        return (
          <>
            added this <AddedLink href={activity.new_value} />
            <WorkItemPart word="to" activity={activity} shown={showIssue} />
          </>
        );
      else if (activity.verb === "updated")
        return (
          <>
            updated the <AddedLink href={activity.old_value} />
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            removed this <AddedLink href={activity.old_value} />
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <Link2Icon size={12} className="text-secondary" aria-hidden="true" />,
  },
  cycles: {
    message: (activity, showIssue, workspaceSlug) => {
      if (activity.verb === "created")
        return (
          <>
            <span className="flex-shrink-0">
              added <Subject activity={activity} shown={showIssue} />{" "}
              <span className="whitespace-nowrap">to the cycle</span>{" "}
            </span>
            <GroupLink kind="cycles" value="new" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
      else if (activity.verb === "updated")
        return (
          <>
            <span className="flex-shrink-0 whitespace-nowrap">set the cycle to </span>
            <GroupLink kind="cycles" value="new" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
      else
        return (
          <>
            removed <IssueLink activity={activity} /> from the cycle{" "}
            <GroupLink kind="cycles" value="old" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
    },
    icon: <CycleIcon height={12} width={12} className="text-secondary" aria-hidden="true" />,
  },
  modules: {
    message: (activity, showIssue, workspaceSlug) => {
      if (activity.verb === "created")
        return (
          <>
            added <Subject activity={activity} shown={showIssue} /> to the module{" "}
            <GroupLink kind="modules" value="new" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
      else if (activity.verb === "updated")
        return (
          <>
            set the module to <GroupLink kind="modules" value="new" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
      else
        return (
          <>
            removed <IssueLink activity={activity} /> from the module{" "}
            <GroupLink kind="modules" value="old" activity={activity} workspaceSlug={workspaceSlug} />
          </>
        );
    },
    icon: <ModuleIcon className="h-3 w-3 !text-secondary" aria-hidden="true" />,
  },
  name: {
    message: (activity, showIssue) => (
      <>
        set the title to <span className="break-all">{activity.new_value}</span>
        <WorkItemPart word="of" activity={activity} shown={showIssue} />
      </>
    ),
    icon: <MessageSquareIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  parent: {
    message: (activity, showIssue) => {
      if (!activity.new_value)
        return (
          <>
            removed the parent <Name>{activity.old_value}</Name>
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            set the parent to <Name>{activity.new_value}</Name>
            <WorkItemPart word="for" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <UsersIcon className="h-3 w-3 !text-secondary" aria-hidden="true" />,
  },
  priority: {
    message: (activity, showIssue) => (
      <>
        set the priority to{" "}
        <span className="font-medium text-primary">
          {activity.new_value ? capitalizeFirstLetter(activity.new_value) : "None"}
        </span>
        <WorkItemPart word="for" activity={activity} shown={showIssue} />
      </>
    ),
    icon: <SignalMediumIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  relates_to: {
    message: (activity, showIssue) => {
      if (activity.old_value === "")
        return (
          <>
            marked that <Subject activity={activity} shown={showIssue} /> relates to <Name>{activity.new_value}</Name>.
          </>
        );
      else
        return (
          <>
            removed the relation from <Name>{activity.old_value}</Name>.
          </>
        );
    },
    icon: <RelatedIcon height="12" width="12" className="text-secondary" />,
  },
  blocking: {
    message: (activity, showIssue) => {
      if (activity.old_value === "")
        return (
          <>
            marked <Subject activity={activity} shown={showIssue} /> as blocking <Name>{activity.new_value}</Name>.
          </>
        );
      else
        return (
          <>
            removed the blocking work item <Name>{activity.old_value}</Name>.
          </>
        );
    },
    icon: <BlockerIcon height="12" width="12" className="text-secondary" />,
  },
  blocked_by: {
    message: (activity, showIssue) => {
      if (activity.old_value === "")
        return (
          <>
            marked <Subject activity={activity} shown={showIssue} /> as blocked by <Name>{activity.new_value}</Name>.
          </>
        );
      else
        return (
          <>
            marked <Subject activity={activity} shown={showIssue} /> as no longer blocked by{" "}
            <Name>{activity.old_value}</Name>.
          </>
        );
    },
    icon: <BlockedIcon height="12" width="12" className="text-secondary" />,
  },
  duplicate: {
    message: (activity, showIssue) => {
      if (activity.old_value === "")
        return (
          <>
            marked <Subject activity={activity} shown={showIssue} /> as duplicate of <Name>{activity.new_value}</Name>.
          </>
        );
      else
        return (
          <>
            removed <Subject activity={activity} shown={showIssue} /> as a duplicate of{" "}
            <Name>{activity.old_value}</Name>.
          </>
        );
    },
    icon: <CopyPlus size={12} className="text-secondary" />,
  },
  state: {
    message: (activity, showIssue) => (
      <>
        set the state to <span className="font-medium break-all text-primary">{activity.new_value}</span>
        <WorkItemPart word="for" activity={activity} shown={showIssue} />
      </>
    ),
    icon: <LayoutGridIcon size={12} className="text-secondary" aria-hidden="true" />,
  },
  start_date: {
    message: (activity, showIssue) => {
      if (!activity.new_value)
        return (
          <>
            removed the start date
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            set the start date to{" "}
            <span className="font-medium whitespace-nowrap text-primary">
              {renderFormattedDate(activity.new_value)}
            </span>
            <WorkItemPart word="for" activity={activity} shown={showIssue} />
          </>
        );
    },
    icon: <Calendar size={12} className="text-secondary" aria-hidden="true" />,
  },
  target_date: {
    message: (activity, showIssue) => {
      if (!activity.new_value)
        return (
          <>
            removed the due date
            <WorkItemPart word="from" activity={activity} shown={showIssue} />
          </>
        );
      else
        return (
          <>
            set the due date to{" "}
            <span className="font-medium whitespace-nowrap text-primary">
              {renderFormattedDate(activity.new_value)}
            </span>
            {showIssue && (
              <>
                <IssueLink activity={activity} />
              </>
            )}
          </>
        );
    },
    icon: <Calendar size={12} className="text-secondary" aria-hidden="true" />,
  },
  inbox: {
    message: (activity, showIssue) => (
      <>
        {getInboxUserActivityMessage(activity, showIssue)}
        {showIssue && (
          <>
            {" "}
            <IssueLink activity={activity} />
          </>
        )}
        {activity.verb === "2" && ` from intake by marking a duplicate work item.`}
      </>
    ),
    icon: <IntakeIcon className="size-3 text-secondary" aria-hidden="true" />,
  },
};

export function ActivityIcon({ activity }: { activity: IIssueActivity }) {
  return <>{activityDetails[activity.field as keyof typeof activityDetails]?.icon}</>;
}

type ActivityMessageProps = {
  activity: IIssueActivity;
  showIssue?: boolean;
};

export function ActivityMessage({ activity, showIssue = false }: ActivityMessageProps) {
  // router params
  const { workspaceSlug } = useParams();
  const activityField = activity.field ?? "issue";

  return (
    <>
      {activityDetails[activityField as keyof typeof activityDetails]?.message(
        activity,
        showIssue,
        workspaceSlug ? workspaceSlug.toString() : (activity.workspace_detail?.slug ?? "")
      )}
    </>
  );
}
