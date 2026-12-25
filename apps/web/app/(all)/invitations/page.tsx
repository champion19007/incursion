// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { observer } from "mobx-react";
import Link from "next/link";
import { useTranslation } from "@plane/i18n";
import { getButtonStyling } from "@plane/propel/button";
import { IncursionLogo } from "@plane/propel/icons";
import { JoinByDomain } from "@/components/workspace/join-by-domain";
import { useUser } from "@/hooks/store/user";
import { AuthenticationWrapper } from "@/lib/wrappers/authentication-wrapper";

/** Workspaces this person can join. Emailed invitations need no page: signing in accepts them. */
function JoinWorkspacePage() {
  const { t } = useTranslation();
  const { data: user } = useUser();
  return (
    <AuthenticationWrapper>
      <main className="flex h-full overflow-y-auto bg-surface-1 px-6 py-12">
        <div className="m-auto flex w-full max-w-md flex-col gap-6">
          <Link href="/" aria-label={t("back_to_home")} className="w-fit">
            <IncursionLogo className="h-9 w-auto text-primary" />
          </Link>
          <div>
            <h1 className="text-20 font-semibold text-primary">{t("join_a_workspace")}</h1>
            <p className="mt-2 text-14 leading-6 text-secondary">
              Workspaces open to everyone at your company. You are signed in as {user?.email}.
            </p>
          </div>
          <JoinByDomain />
          <p className="text-13 leading-5 text-secondary">
            Invited by email? Sign out, then sign in with the address the invitation was sent to. You join
            automatically.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className={getButtonStyling("secondary", "lg")}>
              {t("back_to_home")}
            </Link>
            <Link href="/create-workspace" className={getButtonStyling("secondary", "lg")}>
              {t("create_workspace")}
            </Link>
          </div>
        </div>
      </main>
    </AuthenticationWrapper>
  );
}

export default observer(JoinWorkspacePage);
