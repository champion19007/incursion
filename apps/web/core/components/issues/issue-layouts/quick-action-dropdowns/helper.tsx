/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo } from "react";
import {
  XCircle,
  ArchiveRestoreIcon,
  ArrowDownToLine,
  ArrowUpToLine,
  GitBranch,
  Hash,
  Pin,
  PinOff,
  Type,
  UserMinus2,
  UserPlus2,
} from "lucide-react";
// plane imports
import { useTranslation } from "@plane/i18n";
import {
  LinkIcon,
  CopyIcon,
  NewTabIcon,
  EditIcon,
  ArchiveIcon,
  TrashIcon,
  ContrastIcon,
  DoubleCircleIcon,
  StateGroupIcon,
} from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { EIssuesStoreType, ICycle, TIssue } from "@plane/types";
import type { TContextMenuItem } from "@plane/ui";
import {
  copyTextToClipboard,
  copyUrlToClipboard,
  cn,
  generateWorkItemLink,
  renderFormattedPayloadDate,
} from "@plane/utils";
// hooks
import { branchName } from "@/components/power-k/core/branch-name";
import { useCycle } from "@/hooks/store/use-cycle";
import { useFavorite } from "@/hooks/store/use-favorite";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useIssues } from "@/hooks/store/use-issues";
import { useLabel } from "@/hooks/store/use-label";
import { useMember } from "@/hooks/store/use-member";
import { useProject } from "@/hooks/store/use-project";
import { useProjectState } from "@/hooks/store/use-project-state";
import { useUser } from "@/hooks/store/user";
import { createCopyMenuWithDuplication } from "./copy-menu-helper";
import { workItemMarkdown } from "./work-item-markdown";

// Generic helper function to handle optional function calls gracefully
// Overload for functions without parameters
export function handleOptionalAction(
  optionalFn: (() => void) | (() => Promise<void>) | undefined,
  actionName: string
): void;

// Overload for functions with one parameter
export function handleOptionalAction<T>(
  optionalFn: ((param: T) => void) | ((param: T) => Promise<void>) | undefined,
  actionName: string,
  param: T
): void;

// Implementation
export function handleOptionalAction<T>(
  optionalFn: (() => void) | (() => Promise<void>) | ((param: T) => void) | ((param: T) => Promise<void>) | undefined,
  actionName: string,
  param?: T
): void {
  if (optionalFn) {
    if (param !== undefined) {
      (optionalFn as (param: T) => void | Promise<void>)(param);
    } else {
      (optionalFn as () => void | Promise<void>)();
    }
  } else {
    setToast({
      type: TOAST_TYPE.ERROR,
      title: "Action not available",
      message: `${actionName} action is not implemented.`,
    });
  }
}

export interface MenuItemFactoryProps {
  issue: TIssue;
  workspaceSlug?: string;
  projectIdentifier?: string;
  activeLayout?: string;
  isEditingAllowed: boolean;
  isArchivingAllowed?: boolean;
  isDeletingAllowed: boolean;
  isRestoringAllowed?: boolean;
  isInArchivableGroup?: boolean;
  issueTypeDetail?: { is_active?: boolean };
  // Action handlers
  setIssueToEdit: (issue: TIssue | undefined) => void;
  setCreateUpdateIssueModal: (open: boolean) => void;
  setDeleteIssueModal: (open: boolean) => void;
  setArchiveIssueModal?: (open: boolean) => void;
  setDuplicateWorkItemModal?: (open: boolean) => void;
  handleRemoveFromView?: () => void;
  handleRestore?: () => Promise<void>;
  // External handlers
  handleDelete?: () => Promise<void>;
  handleUpdate?: (data: TIssue) => Promise<void>;
  handleArchive?: () => Promise<void>;
  // Context-specific data
  cycleId?: string;
  moduleId?: string;
  storeType?: EIssuesStoreType;
}

// Common action handlers hook
export const useIssueActionHandlers = (props: MenuItemFactoryProps) => {
  const { issue, workspaceSlug, projectIdentifier, handleRestore } = props;

  const workItemLink = useMemo(
    () =>
      generateWorkItemLink({
        workspaceSlug,
        projectId: issue?.project_id,
        issueId: issue?.id,
        projectIdentifier,
        sequenceId: issue?.sequence_id,
      }),
    [workspaceSlug, projectIdentifier, issue]
  );

  const handleCopyIssueLink = () =>
    copyUrlToClipboard(workItemLink).then(() =>
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Link copied",
        message: "Work item link copied to clipboard",
      })
    );

  const handleOpenInNewTab = () => window.open(workItemLink, "_blank");

  const handleIssueRestore = async () => {
    if (!handleRestore) {
      handleOptionalAction(handleRestore, "Restore");
      return;
    }
    await handleRestore()
      // oxlint-disable-next-line promise/always-return
      .then(() => {
        setToast({
          type: TOAST_TYPE.SUCCESS,
          title: "Restore success",
          message: "Your work item can be found in project work items.",
        });
      })
      .catch(() => {
        setToast({
          type: TOAST_TYPE.ERROR,
          title: "Error!",
          message: "Work item could not be restored. Please try again.",
        });
      });
  };

  return {
    workItemLink,
    handleCopyIssueLink,
    handleOpenInNewTab,
    handleIssueRestore,
  };
};

/** The yyyy-mm-dd part of a date string, for comparing days as text. */
const day = (date: string | null | undefined) => date?.slice(0, 10) ?? "";

export const useMenuItemFactory = (props: MenuItemFactoryProps) => {
  const { t } = useTranslation();
  const actionHandlers = useIssueActionHandlers(props);

  const {
    issue,
    activeLayout = "",
    isEditingAllowed,
    isArchivingAllowed = false,
    isDeletingAllowed,
    isRestoringAllowed = false,
    isInArchivableGroup = false,
    issueTypeDetail,
    setIssueToEdit,
    setCreateUpdateIssueModal,
    setDeleteIssueModal,
    setArchiveIssueModal,
    setDuplicateWorkItemModal,
    handleRemoveFromView,
    handleUpdate,
    projectIdentifier,
  } = props;
  const slug = props.workspaceSlug;
  // store hooks
  const { entityMap, addFavorite, removeFavoriteEntity } = useFavorite();
  const { getProjectStates, getStateById } = useProjectState();
  const { data: currentUser } = useUser();
  const { issueMap } = useIssues();
  const { addCycleToIssue } = useIssueDetail();
  const { getProjectCycleDetails } = useCycle();
  const { getProjectById, getProjectIdentifierById } = useProject();
  const { getUserDetails } = useMember();
  const { getLabelById } = useLabel();

  const createEditMenuItem = (customEditAction?: () => void): TContextMenuItem => ({
    key: "edit",
    title: t("common.actions.edit"),
    icon: EditIcon,
    action:
      customEditAction ||
      (() => {
        setIssueToEdit(issue);
        setCreateUpdateIssueModal(true);
      }),
    shouldRender: isEditingAllowed,
  });

  const createCopyMenuItem = (workspaceSlug?: string): TContextMenuItem => {
    const baseItem = {
      key: "make-a-copy",
      title: t("common.actions.make_a_copy"),
      icon: CopyIcon,
      action: () => {
        setCreateUpdateIssueModal(true);
      },
      shouldRender: isEditingAllowed && (issueTypeDetail?.is_active ?? true),
    };

    return createCopyMenuWithDuplication({
      baseItem,
      activeLayout,
      setCreateUpdateIssueModal,
      setDuplicateWorkItemModal,
      workspaceSlug,
    });
  };

  const createOpenInNewTabMenuItem = (): TContextMenuItem => ({
    key: "open-in-new-tab",
    title: t("common.actions.open_in_new_tab"),
    icon: NewTabIcon,
    action: actionHandlers.handleOpenInNewTab,
  });

  const createCopyLinkMenuItem = (): TContextMenuItem => ({
    key: "copy-link",
    title: t("common.actions.copy_link"),
    icon: LinkIcon,
    action: actionHandlers.handleCopyIssueLink,
  });

  const createRemoveFromCycleMenuItem = (): TContextMenuItem => ({
    key: "remove-from-cycle",
    title: "Remove from cycle",
    icon: XCircle,
    action: () => handleOptionalAction(handleRemoveFromView, "Remove from cycle"),
    shouldRender: isEditingAllowed,
  });

  const createRemoveFromModuleMenuItem = (): TContextMenuItem => ({
    key: "remove-from-module",
    title: "Remove from module",
    icon: XCircle,
    action: () => handleOptionalAction(handleRemoveFromView, "Remove from module"),
    shouldRender: isEditingAllowed,
  });

  const createArchiveMenuItem = (): TContextMenuItem => ({
    key: "archive",
    title: t("common.actions.archive"),
    description: isInArchivableGroup ? undefined : t("issue.archive.description"),
    icon: ArchiveIcon,
    className: "items-start",
    iconClassName: "mt-1",
    action: () => handleOptionalAction(setArchiveIssueModal, "Archive", true),
    disabled: !isInArchivableGroup,
    shouldRender: isArchivingAllowed,
  });

  const createRestoreMenuItem = (): TContextMenuItem => ({
    key: "restore",
    title: "Restore",
    icon: ArchiveRestoreIcon,
    action: actionHandlers.handleIssueRestore,
    shouldRender: isRestoringAllowed,
  });

  const createDeleteMenuItem = (): TContextMenuItem => ({
    key: "delete",
    title: t("common.actions.delete"),
    icon: TrashIcon,
    action: () => {
      setDeleteIssueModal(true);
    },
    shouldRender: isDeletingAllowed,
  });

  // --- quick edits and copy actions ---
  const canUpdate = isEditingAllowed && !!handleUpdate;
  const workItemKey = `${projectIdentifier ?? getProjectIdentifierById(issue.project_id)}-${issue.sequence_id}`;

  const updateIssue = (data: Partial<TIssue>) =>
    handleUpdate?.(data as TIssue).catch(() =>
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error!",
        message: "Work item could not be updated. Please try again.",
      })
    );

  const copyWithToast = (text: string, title: string) =>
    copyTextToClipboard(text).then(
      () => setToast({ type: TOAST_TYPE.SUCCESS, title }),
      () => setToast({ type: TOAST_TYPE.ERROR, title: "Could not copy" })
    );

  const createMoveToStateMenuItem = (): TContextMenuItem => ({
    key: "move-to-state",
    title: "Move to state",
    icon: DoubleCircleIcon,
    action: () => {},
    shouldRender: canUpdate,
    nestedMenuItems: (getProjectStates(issue.project_id) ?? []).map((state) => ({
      key: `move-to-state-${state.id}`,
      title: state.name,
      icon: ({ className }: { className?: string }) => (
        <StateGroupIcon stateGroup={state.group} color={state.color} className={className} />
      ),
      action: () => updateIssue({ state_id: state.id }),
      disabled: state.id === issue.state_id,
    })),
  });

  const isAssignedToMe = !!currentUser && issue.assignee_ids.includes(currentUser.id);
  const createAssignToMeMenuItem = (): TContextMenuItem => ({
    key: "assign-to-me",
    title: isAssignedToMe ? "Remove me" : "Assign to me",
    icon: isAssignedToMe ? UserMinus2 : UserPlus2,
    action: () => {
      if (!currentUser) return;
      updateIssue({
        assignee_ids: isAssignedToMe
          ? issue.assignee_ids.filter((id) => id !== currentUser.id)
          : [...issue.assignee_ids, currentUser.id],
      });
    },
    shouldRender: canUpdate && !!currentUser,
  });

  // Board columns order by sort_order (drag and drop steps by 65535), so the edges of the state's column are its min / max.
  // ponytail: scans the loaded issue map on click; only loaded siblings count.
  const moveToEdge = (edge: "top" | "bottom") => {
    const siblingOrders = Object.values(issueMap)
      .filter(
        (i) => i.id !== issue.id && i.project_id === issue.project_id && i.state_id === issue.state_id && !i.archived_at
      )
      .map((i) => i.sort_order);
    if (siblingOrders.length === 0) return;
    const min = Math.min(...siblingOrders);
    const max = Math.max(...siblingOrders);
    if (edge === "top" && issue.sort_order >= min) updateIssue({ sort_order: min - 65535 });
    if (edge === "bottom" && issue.sort_order <= max) updateIssue({ sort_order: max + 65535 });
  };

  const createMoveToTopMenuItem = (): TContextMenuItem => ({
    key: "move-to-top",
    title: "Move to top",
    icon: ArrowUpToLine,
    action: () => moveToEdge("top"),
    shouldRender: canUpdate,
  });

  const createMoveToBottomMenuItem = (): TContextMenuItem => ({
    key: "move-to-bottom",
    title: "Move to bottom",
    icon: ArrowDownToLine,
    action: () => moveToEdge("bottom"),
    shouldRender: canUpdate,
  });

  // "Current" holds today; "next" is the earliest one starting after today.
  const cyclesOn = !!getProjectById(issue.project_id)?.cycle_view;
  const today = renderFormattedPayloadDate(new Date()) ?? "";
  const cycles = (cyclesOn && issue.project_id && getProjectCycleDetails(issue.project_id)) || [];
  const currentCycle = cycles.find((c) => day(c.start_date) && day(c.start_date) <= today && today <= day(c.end_date));
  const nextCycle = cycles
    .filter((c) => day(c.start_date) > today)
    .reduce<ICycle | undefined>(
      (earliest, c) => (!earliest || day(c.start_date) < day(earliest.start_date) ? c : earliest),
      undefined
    );

  const createAddToCycleMenuItem = (key: string, title: string, cycle: ICycle | undefined): TContextMenuItem => ({
    key,
    title,
    description: cycle?.name,
    icon: ContrastIcon,
    action: () => {
      if (!cycle || !props.workspaceSlug || !issue.project_id) return;
      addCycleToIssue(props.workspaceSlug, issue.project_id, cycle.id, issue.id).catch(() =>
        setToast({ type: TOAST_TYPE.ERROR, title: "Error!", message: "Work item could not be added to the cycle." })
      );
    },
    disabled: !cycle || issue.cycle_id === cycle.id,
    shouldRender: isEditingAllowed && cyclesOn,
  });

  const createCopyIdMenuItem = (): TContextMenuItem => ({
    key: "copy-id",
    title: "Copy ID",
    icon: Hash,
    action: () => copyWithToast(workItemKey, "ID copied"),
  });

  const createCopyTitleMenuItem = (): TContextMenuItem => ({
    key: "copy-title",
    title: "Copy title",
    icon: Type,
    action: () => copyWithToast(issue.name, "Title copied"),
  });

  const createCopyBranchNameMenuItem = (): TContextMenuItem => ({
    key: "copy-branch-name",
    title: "Copy branch name",
    icon: GitBranch,
    action: () => copyWithToast(branchName(workItemKey, issue.name), "Branch name copied"),
  });

  const createCopyMarkdownMenuItem = (): TContextMenuItem => ({
    key: "copy-markdown",
    title: "Copy as Markdown",
    icon: CopyIcon,
    action: () =>
      copyWithToast(
        workItemMarkdown({
          key: workItemKey,
          title: issue.name,
          state: getStateById(issue.state_id)?.name,
          priority: issue.priority ?? undefined,
          assignees: issue.assignee_ids.flatMap((id) => getUserDetails(id)?.display_name ?? []),
          labels: issue.label_ids.flatMap((id) => getLabelById(id)?.name ?? []),
          dueDate: issue.target_date,
          descriptionHtml: issue.description_html,
          link: new URL(actionHandlers.workItemLink, window.location.origin).toString(),
        }),
        "Copied as Markdown"
      ),
  });

  // Shortcut's "Pin Story": the work item shows under Pinned in the sidebar, for you only.
  const isPinned = !!entityMap[issue.id];
  const createPinMenuItem = (): TContextMenuItem => ({
    key: "pin",
    title: isPinned ? "Unpin" : "Pin",
    icon: isPinned ? PinOff : Pin,
    action: () => {
      if (!slug) return;
      const done = isPinned
        ? removeFavoriteEntity(slug, issue.id)
        : addFavorite(slug, {
            entity_type: "issue",
            entity_identifier: issue.id,
            project_id: issue.project_id,
            entity_data: { name: issue.name },
          });
      done.catch(() => setToast({ type: TOAST_TYPE.ERROR, title: isPinned ? "Could not unpin" : "Could not pin" }));
    },
    shouldRender: !!slug && !!issue.project_id && !issue.archived_at,
  });

  /** The quick edits, cycle and copy groups, in menu order. */
  const createQuickActionGroups = (): TContextMenuItem[][] => [
    [createMoveToStateMenuItem(), createAssignToMeMenuItem(), createMoveToTopMenuItem(), createMoveToBottomMenuItem()],
    [
      createAddToCycleMenuItem("add-to-current-cycle", "Add to current cycle", currentCycle),
      createAddToCycleMenuItem("add-to-next-cycle", "Add to next cycle", nextCycle),
    ],
    createCopyMenuItems(),
    [createPinMenuItem()],
  ];

  const createCopyMenuItems = (): TContextMenuItem[] => [
    createCopyIdMenuItem(),
    createCopyTitleMenuItem(),
    createCopyBranchNameMenuItem(),
    createCopyMarkdownMenuItem(),
  ];

  return {
    ...actionHandlers,
    createQuickActionGroups,
    createCopyMenuItems,
    createCopyMarkdownMenuItem,
    createEditMenuItem,
    createCopyMenuItem,
    createOpenInNewTabMenuItem,
    createCopyLinkMenuItem,
    createRemoveFromCycleMenuItem,
    createRemoveFromModuleMenuItem,
    createArchiveMenuItem,
    createRestoreMenuItem,
    createDeleteMenuItem,
  };
};

const SEPARATOR_CLASS = "mt-1 rounded-none border-t-[0.5px] border-subtle-1 pt-2";

/** Drops hidden items and empty groups, and draws a line above each group after the first. */
const withSeparators = (groups: TContextMenuItem[][]): TContextMenuItem[] =>
  groups
    .map((group) => group.filter((item) => item.shouldRender !== false))
    .filter((group) => group.length > 0)
    .flatMap((group, groupIndex) =>
      group.map((item, index) =>
        groupIndex > 0 && index === 0 ? { ...item, className: cn(item.className, SEPARATOR_CLASS) } : item
      )
    );

// Predefined menu item sets for different contexts
export const useProjectIssueMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  return useMemo(
    () =>
      withSeparators([
        [
          factory.createEditMenuItem(),
          factory.createCopyMenuItem(),
          factory.createOpenInNewTabMenuItem(),
          factory.createCopyLinkMenuItem(),
        ],
        ...factory.createQuickActionGroups(),
        [factory.createArchiveMenuItem(), factory.createDeleteMenuItem()],
      ]),
    [factory]
  );
};

export const useWorkItemDetailMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  return useMemo(
    () => [
      factory.createCopyMenuItem(props.workspaceSlug),
      factory.createOpenInNewTabMenuItem(),
      factory.createCopyMarkdownMenuItem(),
      factory.createArchiveMenuItem(),
      factory.createRestoreMenuItem(),
      factory.createDeleteMenuItem(),
    ],
    // oxlint-disable-next-line eslint-plugin-react-hooks/exhaustive-deps
    [factory]
  );
};

export const useAllIssueMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  return useMemo(
    () =>
      withSeparators([
        [
          factory.createEditMenuItem(),
          factory.createCopyMenuItem(),
          factory.createOpenInNewTabMenuItem(),
          factory.createCopyLinkMenuItem(),
        ],
        ...factory.createQuickActionGroups(),
        [factory.createArchiveMenuItem(), factory.createDeleteMenuItem()],
      ]),
    [factory]
  );
};

export const useCycleIssueMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  const customEditAction = () => {
    props.setIssueToEdit({
      ...props.issue,
      cycle_id: props.cycleId ?? null,
    });
    props.setCreateUpdateIssueModal(true);
  };

  return useMemo(
    () =>
      withSeparators([
        [
          factory.createEditMenuItem(customEditAction),
          factory.createCopyMenuItem(),
          factory.createOpenInNewTabMenuItem(),
          factory.createCopyLinkMenuItem(),
        ],
        ...factory.createQuickActionGroups(),
        [factory.createRemoveFromCycleMenuItem(), factory.createArchiveMenuItem(), factory.createDeleteMenuItem()],
      ]),
    // oxlint-disable-next-line eslint-plugin-react-hooks/exhaustive-deps
    [factory, props.cycleId]
  );
};

export const useModuleIssueMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  const customEditAction = () => {
    props.setIssueToEdit({
      ...props.issue,
      module_ids: props.moduleId ? [props.moduleId] : [],
    });
    props.setCreateUpdateIssueModal(true);
  };

  return useMemo(
    () =>
      withSeparators([
        [
          factory.createEditMenuItem(customEditAction),
          factory.createCopyMenuItem(),
          factory.createOpenInNewTabMenuItem(),
          factory.createCopyLinkMenuItem(),
        ],
        ...factory.createQuickActionGroups(),
        [factory.createRemoveFromModuleMenuItem(), factory.createArchiveMenuItem(), factory.createDeleteMenuItem()],
      ]),
    // oxlint-disable-next-line eslint-plugin-react-hooks/exhaustive-deps
    [factory, props.moduleId]
  );
};

export const useArchivedIssueMenuItems = (props: MenuItemFactoryProps): TContextMenuItem[] => {
  const factory = useMenuItemFactory(props);

  return useMemo(
    () =>
      withSeparators([
        [factory.createRestoreMenuItem(), factory.createOpenInNewTabMenuItem(), factory.createCopyLinkMenuItem()],
        factory.createCopyMenuItems(),
        [factory.createDeleteMenuItem()],
      ]),
    [factory]
  );
};
