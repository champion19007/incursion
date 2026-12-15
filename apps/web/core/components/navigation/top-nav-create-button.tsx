// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
// plane imports
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { Button, getButtonStyling } from "@plane/propel/button";
import { EUserProjectRoles } from "@plane/types";
import { CustomMenu } from "@plane/ui";
import { cn } from "@plane/utils";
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
/** compact: the sidebar version, a logo-orange "+" (the label shows on hover) beside the menu arrow. */
export const TopNavCreateButton = observer(function TopNavCreateButton({ compact = false }: { compact?: boolean }) {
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

  if (compact)
    return (
      <div data-tour="create" className="flex h-7 shrink-0 items-center overflow-hidden rounded-lg bg-ember text-white">
        <button
          type="button"
          title={primaryLabel}
          aria-label={primaryLabel}
          onClick={() => create(primary.kind)}
          disabled={primary.disabled}
          className="flex h-full w-7 items-center justify-center hover:bg-ember-hover disabled:opacity-60"
        >
          <Plus className="size-4" />
        </button>
        {items.length > 0 && (
          <CustomMenu
            customButton={<ChevronDown className="size-3" />}
            customButtonClassName="flex h-7 w-4 items-center justify-center border-l border-white/25 hover:bg-ember-hover"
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
        className={cn(
          "hidden max-w-48 border-ember bg-ember text-white hover:border-ember-hover hover:bg-ember-hover active:bg-ember-hover md:inline-flex",
          { "rounded-r-none": items.length > 0 }
        )}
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
          customButtonClassName={cn(
            getButtonStyling("primary", "lg"),
            "w-8 border-ember bg-ember px-0 text-white hover:border-ember-hover hover:bg-ember-hover active:bg-ember-hover md:ml-px md:w-6 md:rounded-l-none"
          )}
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
