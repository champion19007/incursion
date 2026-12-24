/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import useSWR from "swr";
import { useTranslation } from "@plane/i18n";
import { IncursionLogo } from "@plane/propel/icons";
import type { IWorkspaceMemberInvitation } from "@plane/types";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { WorkspaceLogo } from "@/components/workspace/logo";
import { EAuthModes, EAuthSteps } from "@/helpers/authentication.helper";
import { WorkspaceService } from "@/services/workspace.service";

type TAuthHeader = {
  workspaceSlug: string | undefined;
  invitationId: string | undefined;
  invitationEmail: string | undefined;
  authMode: EAuthModes;
  currentAuthStep: EAuthSteps;
};

const Titles = {
  [EAuthModes.SIGN_IN]: {
    [EAuthSteps.EMAIL]: {
      header: "Log in to Incursion",
      subHeader: "Welcome back. Pick up where your team left off.",
    },
    [EAuthSteps.PASSWORD]: {
      header: "Log in to Incursion",
      subHeader: "Welcome back. Pick up where your team left off.",
    },
    [EAuthSteps.UNIQUE_CODE]: {
      header: "Log in to Incursion",
      subHeader: "Welcome back. Pick up where your team left off.",
    },
  },
  [EAuthModes.SIGN_UP]: {
    [EAuthSteps.EMAIL]: {
      header: "Create your account",
      subHeader: "Plan, track and ship work with your team.",
    },
    [EAuthSteps.PASSWORD]: {
      header: "Create your account",
      subHeader: "Plan, track and ship work with your team.",
    },
    [EAuthSteps.UNIQUE_CODE]: {
      header: "Create your account",
      subHeader: "Plan, track and ship work with your team.",
    },
  },
};

const workSpaceService = new WorkspaceService();

export const AuthHeader = observer(function AuthHeader(props: TAuthHeader) {
  const { workspaceSlug, invitationId, invitationEmail, authMode, currentAuthStep } = props;
  const { t } = useTranslation();

  const { data: invitation, isLoading } = useSWR(
    workspaceSlug && invitationId ? `WORKSPACE_INVITATION_${workspaceSlug}_${invitationId}` : null,
    async () => workspaceSlug && invitationId && workSpaceService.getWorkspaceInvitation(workspaceSlug, invitationId),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
    }
  );

  const getHeaderSubHeader = (
    step: EAuthSteps,
    mode: EAuthModes,
    pendingInvitation: IWorkspaceMemberInvitation | undefined,
    email: string | undefined
  ) => {
    if (pendingInvitation && email && pendingInvitation.email === email && pendingInvitation.workspace) {
      const workspace = pendingInvitation.workspace;
      return {
        header: (
          <div className="relative inline-flex items-center gap-2">
            {t("common.join")}{" "}
            <WorkspaceLogo logo={workspace?.logo_url} name={workspace?.name} classNames="size-9 flex-shrink-0" />{" "}
            {workspace.name}
          </div>
        ),
        subHeader:
          mode == EAuthModes.SIGN_UP
            ? "Create an account to start managing work with your team."
            : "Log in to start managing work with your team.",
      };
    }

    return Titles[mode][step];
  };

  const { header, subHeader } = getHeaderSubHeader(currentAuthStep, authMode, invitation || undefined, invitationEmail);

  if (isLoading)
    return (
      <div className="flex h-full w-full items-center justify-center">
        <LogoSpinner />
      </div>
    );

  return <AuthHeaderBase subHeader={subHeader} header={header} />;
});

type TAuthHeaderBase = {
  header: React.ReactNode;
  subHeader: string;
};

export function AuthHeaderBase(props: TAuthHeaderBase) {
  return (
    // The bare Incursion mark (no tile around it) over a short title and one line under it.
    <div className="flex flex-col items-center gap-4 text-center">
      <IncursionLogo width="44" height="44" aria-hidden="true" />
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[24px] leading-8 font-semibold tracking-tight text-primary">{props.header}</h1>
        <p className="text-14 text-tertiary">{props.subHeader}</p>
      </div>
    </div>
  );
}
