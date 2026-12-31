/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { IncursionLogo } from "@incursion/propel/icons";
import { LogoSpinner } from "@/components/common/logo-spinner";
import { EAuthModes, EAuthSteps } from "@/helpers/authentication.helper";

type TAuthHeader = {
  invitationId: string | undefined;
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

type TInvitation = { workspace: string; inviter: string };

/** The invitation the page's link names; undefined once it is used or withdrawn. */
const readInvitation = async (url: string): Promise<TInvitation | undefined> => {
  const response = await fetch(url);
  return response.ok ? response.json() : undefined;
};

export function AuthHeader({ invitationId, authMode, currentAuthStep }: TAuthHeader) {
  const { data: invitation, isLoading } = useSWR(
    invitationId ? `/api/auth/invitations/${encodeURIComponent(invitationId)}` : null,
    readInvitation,
    { revalidateOnFocus: false, shouldRetryOnError: false }
  );

  if (isLoading)
    return (
      <div className="flex h-full w-full items-center justify-center">
        <LogoSpinner />
      </div>
    );

  if (invitation)
    return (
      <AuthHeaderBase
        header={`Join ${invitation.workspace}`}
        subHeader={`${invitation.inviter} invited you to this workspace. ${
          authMode === EAuthModes.SIGN_UP ? "Create your account" : "Log in"
        } to join it.`}
      />
    );

  return <AuthHeaderBase {...Titles[authMode][currentAuthStep]} />;
}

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
