/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React, { useState } from "react";
import { observer } from "mobx-react";
import { cn } from "@plane/utils";
import {
  Activity,
  Compass,
  GraduationCap,
  HelpCircle,
  Inbox,
  MessageSquare,
  Settings2,
  Shield,
  Sprout,
} from "lucide-react";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
// ui
import { CustomMenu } from "@plane/ui";
// components
import { DiagnosticsModal } from "@/components/feedback/diagnostics-modal";
import { FeedbackInboxModal } from "@/components/feedback/feedback-inbox-modal";
import { FeedbackModal, openFeedback } from "@/components/feedback/feedback-modal";
import { InstanceSettingsModal } from "@/components/feedback/instance-settings-modal";
import { PlaneVersionNumber } from "@/components/global/version-number";
// hooks
import { restartTours } from "@/components/tutorials/progress";
import { startPractice, startTour } from "@/components/tutorials/tutorial-host";
import { usePowerK } from "@/hooks/store/use-power-k";
import { useUser } from "@/hooks/store/user";
import { UserService } from "@/services/user.service";

const userService = new UserService();

export const HelpMenuRoot = observer(function HelpMenuRoot() {
  // store hooks
  const { t } = useTranslation();
  const { toggleShortcutsListModal } = usePowerK();
  const { data: user } = useUser();
  // states
  const [isNeedHelpOpen, setIsNeedHelpOpen] = useState(false);
  const [isInboxOpen, setIsInboxOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Instance admins also read what everyone sent.
  const { data: adminStatus } = useSWR("CURRENT_USER_INSTANCE_ADMIN", () =>
    userService.currentUserInstanceAdminStatus()
  );

  return (
    <>
      <FeedbackModal />
      {adminStatus?.is_instance_admin && (
        <>
          <FeedbackInboxModal isOpen={isInboxOpen} onClose={() => setIsInboxOpen(false)} />
          <DiagnosticsModal isOpen={isDiagnosticsOpen} onClose={() => setIsDiagnosticsOpen(false)} />
          <InstanceSettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
        </>
      )}

      <CustomMenu
        customButton={
          <span
            className={cn(
              "flex h-[30px] items-center gap-1.5 rounded-lg border border-subtle bg-surface-1 px-2 text-12 font-semibold text-primary hover:bg-layer-1-hover",
              { "bg-layer-1-hover": isNeedHelpOpen }
            )}
          >
            <HelpCircle className="size-4 text-tertiary" />
            Help
          </span>
        }
        // customButtonClassName="relative grid place-items-center rounded-md p-1.5 outline-none"
        menuButtonOnClick={() => !isNeedHelpOpen && setIsNeedHelpOpen(true)}
        onMenuClose={() => setIsNeedHelpOpen(false)}
        placement="bottom-end"
        maxHeight="lg"
        closeOnSelect
      >
        {/* Tutorials: start every tour again from Home, or make the practice project. */}
        <CustomMenu.MenuItem
          onClick={() => {
            if (!user?.id) return;
            restartTours(user.id);
            // The welcome tour points only at things on every page, so it can start right here.
            startTour("welcome");
          }}
        >
          <div className="flex items-center gap-x-2 rounded-sm text-11">
            <GraduationCap className="h-3.5 w-3.5 text-secondary" size={14} />
            <span className="text-11">Restart tutorials</span>
          </div>
        </CustomMenu.MenuItem>
        <CustomMenu.MenuItem onClick={() => startPractice()}>
          <div className="flex items-center gap-x-2 rounded-sm text-11">
            <Sprout className="h-3.5 w-3.5 text-secondary" size={14} />
            <span className="text-11">Practice with sample data</span>
          </div>
        </CustomMenu.MenuItem>
        <CustomMenu.MenuItem onClick={() => openFeedback("bug")}>
          <div className="flex items-center gap-x-2 rounded-sm text-11">
            <MessageSquare className="h-3.5 w-3.5 text-secondary" size={14} />
            <span className="text-11">Send feedback</span>
          </div>
        </CustomMenu.MenuItem>
        {adminStatus?.is_instance_admin && (
          <CustomMenu.MenuItem onClick={() => setIsInboxOpen(true)}>
            <div className="flex items-center gap-x-2 rounded-sm text-11">
              <Inbox className="h-3.5 w-3.5 text-secondary" size={14} />
              <span className="text-11">Feedback from users</span>
            </div>
          </CustomMenu.MenuItem>
        )}
        {adminStatus?.is_instance_admin && (
          <CustomMenu.MenuItem onClick={() => setIsDiagnosticsOpen(true)}>
            <div className="flex items-center gap-x-2 rounded-sm text-11">
              <Activity className="h-3.5 w-3.5 text-secondary" size={14} />
              <span className="text-11">Diagnostics</span>
            </div>
          </CustomMenu.MenuItem>
        )}
        {adminStatus?.is_instance_admin && (
          <CustomMenu.MenuItem onClick={() => setIsSettingsOpen(true)}>
            <div className="flex items-center gap-x-2 rounded-sm text-11">
              <Settings2 className="h-3.5 w-3.5 text-secondary" size={14} />
              <span className="text-11">Instance settings</span>
            </div>
          </CustomMenu.MenuItem>
        )}
        <CustomMenu.MenuItem onClick={() => window.open("/spaces/discover", "_blank", "noopener,noreferrer")}>
          <div className="flex items-center gap-x-2 rounded-sm text-11">
            <Compass className="h-3.5 w-3.5 text-secondary" size={14} />
            <span className="text-11">Discover public projects</span>
          </div>
        </CustomMenu.MenuItem>
        <CustomMenu.MenuItem onClick={() => window.open("/privacy.html", "_blank", "noopener,noreferrer")}>
          <div className="flex items-center gap-x-2 rounded-sm text-11">
            <Shield className="h-3.5 w-3.5 text-secondary" size={14} />
            <span className="text-11">Privacy policy</span>
          </div>
        </CustomMenu.MenuItem>
        <div className="my-1 border-t border-subtle" />
        <CustomMenu.MenuItem>
          <button
            type="button"
            onClick={() => toggleShortcutsListModal(true)}
            className="justify-sbg-layer-211 flex w-full items-center hover:bg-layer-1"
          >
            <span className="text-11">{t("keyboard_shortcuts")}</span>
          </button>
        </CustomMenu.MenuItem>
        <div className="mt-1 border-t border-subtle px-1 pt-2 text-11 text-secondary">
          <PlaneVersionNumber />
        </div>
      </CustomMenu>
    </>
  );
});
