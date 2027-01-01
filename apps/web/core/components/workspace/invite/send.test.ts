// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { describe, expect, it } from "vitest";
import { EUserPermissions } from "@incursion/types";
import type { IWorkspaceMemberInvitation } from "@incursion/types";
import { invitePeople } from "./send";

describe("invitePeople", () => {
  it("says what happened to each person, even when one is refused", async () => {
    const waiting: IWorkspaceMemberInvitation[] = [];
    const invited = await invitePeople(
      ["here@example.com", "no@example.com", "new@example.com"],
      EUserPermissions.MEMBER,
      {
        waiting: () => waiting,
        invite: async ({ emails }) => {
          const { email } = emails[0]!;
          if (email === "no@example.com") throw { error: "Already a member" };
          if (email === "here@example.com") return { message: "added" };
          waiting.push({ email, invite_link: "/sign-up?x=1" } as IWorkspaceMemberInvitation);
          return { email_not_sent: true };
        },
      }
    );
    expect(invited).toEqual([
      { email: "here@example.com", link: undefined, isEmailed: true },
      { email: "no@example.com", isEmailed: false, problem: "Already a member" },
      { email: "new@example.com", link: "/sign-up?x=1", isEmailed: false },
    ]);
  });
});
