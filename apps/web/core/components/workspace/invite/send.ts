// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { IWorkspaceBulkInviteFormData, IWorkspaceMemberInvitation, TUserPermissions } from "@incursion/types";

/** `link` is the person's own sign-up link, while they still have to join. */
export type TInvited = { email: string; link?: string; isEmailed: boolean; problem?: string };

type TDeps = {
  invite: (data: IWorkspaceBulkInviteFormData) => Promise<unknown>;
  /** The invitations still waiting, as they are after `invite`. */
  waiting: () => IWorkspaceMemberInvitation[];
};

/**
 * Invites people one at a time, so that one refused address does not hide what happened to the
 * others: with a single request, nobody could tell who had already been added.
 */
export const invitePeople = async (
  emails: string[],
  role: TUserPermissions,
  { invite, waiting }: TDeps
): Promise<TInvited[]> => {
  const invited: TInvited[] = [];
  for (const email of emails) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one person at a time, each with their own answer
      const answer = (await invite({ emails: [{ email, role }] })) as { email_not_sent?: boolean } | undefined;
      const link = waiting().find((invitation) => invitation.email.toLowerCase() === email)?.invite_link;
      invited.push({ email, link, isEmailed: !answer?.email_not_sent });
    } catch (error) {
      const problem = (error as { error?: string } | undefined)?.error ?? "Could not be invited. Try again.";
      invited.push({ email, isEmailed: false, problem });
    }
  }
  return invited;
};
