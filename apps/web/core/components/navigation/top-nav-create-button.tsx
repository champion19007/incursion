// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { ComposeIcon } from "@incursion/propel/icons";
import { EUserProjectRoles } from "@incursion/types";
import { CustomMenu } from "@incursion/ui";
import { cn } from "@incursion/utils";
// components
import { KeySequenceBadge } from "@/components/power-k/ui/modal/command-item-shortcut-badge";
// hooks
import { useCommandPalette } from "@/hooks/store/use-command-palette";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { topNavCreateMenu } from "./top-nav-create";
import type { TTopNavCreateKind } from "./top-nav-create";

/** Create split button: the main part follows the page, the arrow (a "+" on phones) lists the rest. */
/**
 * compact: the sidebar version, a quiet full-width "New work item" row beside the menu arrow, top left.
 * round: phones, a button over the page within reach of the thumb; the menu of other things stays in the sidebar.
 */
export const TopNavCreateButton = observer(function TopNavCreateButton({ variant }: { variant?: "compact" | "round" }) {
  const { t } = useTranslation();
  const router = useAppRouter();
  const params = useParams();
  const pathname = usePathname() ?? "";
  const workspaceSlug = params.workspaceSlug?.toString();
  const projectId = params.projectId?.toString();
  // store hooks
  const {
    toggleCreateIssueModal,
    toggleCreateCycleModal,
    toggleCreateModuleModal,
    toggleCreateViewModal,
    toggleCreatePageModal,
    toggleCreateProjectModal,
  } = useCommandPalette();
  const { joinedProjectIds, getPartialProjectById } = useProject();
  const { allowPermissions } = useUserPermissions();
  // derived values
  const canCreateInProject =
    !!projectId &&
    allowPermissions(
      [EUserProjectRoles.ADMIN, EUserProjectRoles.MEMBER],
      EUserPermissionsLevel.PROJECT,
      workspaceSlug,
      projectId
    );
  const { primary, items } = topNavCreateMenu({
    pathname,
    params,
    isWorkspaceMember: allowPermissions(
      [EUserPermissions.ADMIN, EUserPermissions.MEMBER],
      EUserPermissionsLevel.WORKSPACE
    ),
    isWorkspaceAdmin: allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE),
    hasJoinedProjects: joinedProjectIds.length > 0,
    project: canCreateInProject ? getPartialProjectById(projectId) : undefined,
  });

  // Guests can create nothing here.
  if (primary.disabled && items.length === 0) return null;

  const create = (kind: TTopNavCreateKind) => {
    if (kind === "cycle") return toggleCreateCycleModal(true);
    if (kind === "module") return toggleCreateModuleModal(true);
    if (kind === "view") return toggleCreateViewModal(true);
    if (kind === "page") return toggleCreatePageModal({ isOpen: true });
    if (kind === "project") return toggleCreateProjectModal(true);
    if (kind === "invite") return router.push(`/${workspaceSlug}/settings/members`);
    return toggleCreateIssueModal(true);
  };
  const primaryLabel = primary.label === "New work item" ? t("sidebar.new_work_item") : primary.label;

  if (variant === "round")
    return primary.disabled ? null : (
      <button
        type="button"
        data-tour="create"
        aria-label={primaryLabel}
        onClick={() => create(primary.kind)}
        className="absolute right-4 bottom-4 z-[19] grid size-14 place-items-center rounded-full bg-accent-primary text-on-accent shadow-raised-200 active:bg-accent-primary-active md:hidden"
      >
        <Plus className="size-6" />
      </button>
    );

  if (variant === "compact")
    return (
      <div
        data-tour="create"
        className="flex h-7 w-full shrink-0 items-center overflow-hidden rounded-lg border border-subtle text-secondary"
      >
        <button
          type="button"
          title={primaryLabel}
          aria-label={primaryLabel}
          onClick={() => create(primary.kind)}
          disabled={primary.disabled}
          className="flex h-full flex-1 items-center gap-2 px-2 text-13 font-medium hover:bg-layer-transparent-hover hover:text-primary disabled:opacity-60"
        >
          <ComposeIcon className="size-4 shrink-0" />
          <span className="truncate">{primaryLabel}</span>
        </button>
        {items.length > 0 && (
          <CustomMenu
            customButton={<ChevronDown className="size-3" />}
            customButtonClassName="flex h-7 w-7 items-center justify-center border-l border-subtle hover:bg-layer-transparent-hover"
            ariaLabel="More things to create"
            placement="bottom-start"
            closeOnSelect
          >
            {items.map((item) => (
              <CustomMenu.MenuItem key={item.kind} onClick={() => create(item.kind)}>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-13">{item.kind === "work_item" ? t("sidebar.new_work_item") : item.label}</span>
                  {item.keys && <KeySequenceBadge sequence={item.keys} />}
                </div>
              </CustomMenu.MenuItem>
            ))}
          </CustomMenu>
        )}
      </div>
    );

  return (
    <div data-tour="create" className="flex shrink-0 items-center">
      <Button
        size="lg"
        className={cn("hidden max-w-48 md:inline-flex", { "rounded-r-none": items.length > 0 })}
        onClick={() => create(primary.kind)}
        disabled={primary.disabled}
      >
        <span className="truncate">{primaryLabel}</span>
      </Button>
      {items.length > 0 && (
        <CustomMenu
          customButton={
            <>
              <Plus className="size-4 md:hidden" />
              <ChevronDown className="hidden size-3.5 md:block" />
            </>
          }
          customButtonClassName={cn(getButtonStyling("primary", "lg"), "w-8 px-0 md:ml-px md:w-6 md:rounded-l-none")}
          ariaLabel="More things to create"
          placement="bottom-start"
          closeOnSelect
        >
          {items.map((item) => (
            <CustomMenu.MenuItem key={item.kind} onClick={() => create(item.kind)}>
              <div className="flex items-center justify-between gap-4">
                <span className="text-13">{item.kind === "work_item" ? t("sidebar.new_work_item") : item.label}</span>
                {item.keys && <KeySequenceBadge sequence={item.keys} />}
              </div>
            </CustomMenu.MenuItem>
          ))}
        </CustomMenu>
      )}
    </div>
  );
});
