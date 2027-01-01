/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { IncursionLockup } from "@incursion/propel/icons";
import type { IWorkspace } from "@incursion/types";
// components
import { StatusPage } from "@/components/common/status-page";
import { openNewWorkspace } from "@/components/common/workspace-intro";
import { PageHead } from "@/components/core/page-title";
import { CreateWorkspaceForm } from "@/components/workspace/create-workspace-form";
// hooks
import { useUser, useUserProfile } from "@/hooks/store/user";
import { useInstance } from "@/hooks/store/use-instance";
import { useAppRouter } from "@/hooks/use-app-router";
import { preloadPages } from "@/lib/preload-pages";
// wrappers
import { AuthenticationWrapper } from "@/lib/wrappers/authentication-wrapper";

const CreateWorkspacePage = observer(function CreateWorkspacePage() {
  const { t } = useTranslation();
  // router
  const router = useAppRouter();
  // store hooks
  const { config } = useInstance();
  const { data: currentUser } = useUser();
  const { updateUserProfile } = useUserProfile();
  // derived values
  const isWorkspaceCreationDisabled = config?.is_workspace_creation_disabled ?? false;

  // methods
  const getMailtoHref = () => {
    const subject = t("workspace_creation.request_email.subject");
    const body = t("workspace_creation.request_email.body", {
      firstName: currentUser?.first_name || "",
      lastName: currentUser?.last_name || "",
      email: currentUser?.email || "",
    });

    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  // The app's own code loads while they type, so the new workspace opens without waiting for it.
  useEffect(() => void preloadPages("/new/"), []);

  const onCreated = (workspace: IWorkspace) => {
    // Only remembers which workspace to open next time: nobody waits for it.
    void updateUserProfile({ last_workspace_id: workspace.id });
    openNewWorkspace(workspace);
  };

  if (isWorkspaceCreationDisabled)
    return (
      <AuthenticationWrapper>
        <StatusPage
          scene="locked"
          title={t("workspace_creation.errors.creation_disabled.title")}
          description={t("workspace_creation.errors.creation_disabled.description")}
        >
          <Button variant="primary" size="lg" onClick={() => router.back()}>
            {t("common.go_back")}
          </Button>
          <a href={getMailtoHref()} className={getButtonStyling("secondary", "lg")}>
            {t("workspace_creation.errors.creation_disabled.request_button")}
          </a>
        </StatusPage>
      </AuthenticationWrapper>
    );

  return (
    <AuthenticationWrapper>
      <PageHead title={`${t("workspace_creation.heading")} - Incursion`} />
      <main className="relative flex h-full flex-col bg-surface-1 max-lg:pt-12">
        <header className="absolute top-0 left-0 px-6 pt-6 sm:px-10">
          <Link href="/" aria-label="Incursion" className="inline-block">
            <IncursionLockup height={20} width={95} className="text-primary" />
          </Link>
        </header>
        <CreateWorkspaceForm onCreated={onCreated} />
      </main>
    </AuthenticationWrapper>
  );
});

export default CreateWorkspacePage;
