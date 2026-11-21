// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// One test per rule ported from the Django API (apps/api/plane/app/views/workspace/member.py, invite.py).

import { describe, expect, it } from "vitest";
import {
  canAddMember,
  canChangeRole,
  canLeave,
  canRemoveMember,
  canSeeMemberEmails,
  canUploadFile,
  canViewWorkspace,
  ROLE,
} from "../src/workspace/permissions";

const { ADMIN, MEMBER, GUEST } = ROLE;

describe("workspace permission rules", () => {
  it("any member can view the workspace; outsiders cannot", () => {
    for (const role of [ADMIN, MEMBER, GUEST]) expect(canViewWorkspace(role)).toBeNull();
    expect(canViewWorkspace(null)?.code).toBe("not_a_member");
  });

  it("guests do not see member email addresses", () => {
    expect(canSeeMemberEmails(ADMIN)).toBe(true);
    expect(canSeeMemberEmails(MEMBER)).toBe(true);
    expect(canSeeMemberEmails(GUEST)).toBe(false);
  });

  it("only admins add members", () => {
    expect(canAddMember(ADMIN, MEMBER)).toBeNull();
    expect(canAddMember(MEMBER, GUEST)?.code).toBe("admin_required");
    expect(canAddMember(GUEST, GUEST)?.code).toBe("admin_required");
    expect(canAddMember(null, GUEST)?.code).toBe("not_a_member");
  });

  it("new members must get a valid role", () => {
    expect(canAddMember(ADMIN, 10)?.code).toBe("invalid_role");
    expect(canAddMember(ADMIN, "20")?.code).toBe("invalid_role");
  });

  it("only admins change roles, never their own", () => {
    expect(canChangeRole("a", ADMIN, "b", MEMBER, GUEST)).toBeNull();
    expect(canChangeRole("a", ADMIN, "a", ADMIN, MEMBER)?.code).toBe("cannot_change_own_role");
    expect(canChangeRole("a", MEMBER, "b", GUEST, MEMBER)?.code).toBe("admin_required");
    expect(canChangeRole("a", ADMIN, "b", null, MEMBER)?.code).toBe("member_not_found");
    expect(canChangeRole("a", ADMIN, "b", MEMBER, 99)?.code).toBe("invalid_role");
  });

  it("only admins remove members; not themselves", () => {
    expect(canRemoveMember("a", ADMIN, "b", ADMIN)).toBeNull();
    expect(canRemoveMember("a", ADMIN, "a", ADMIN)?.code).toBe("use_leave");
    expect(canRemoveMember("a", MEMBER, "b", GUEST)?.code).toBe("admin_required");
    expect(canRemoveMember("a", ADMIN, "b", null)?.code).toBe("member_not_found");
  });

  it("the only admin cannot leave", () => {
    expect(canLeave(ADMIN, 1)?.code).toBe("last_admin");
    expect(canLeave(ADMIN, 2)).toBeNull();
    expect(canLeave(MEMBER, 1)).toBeNull();
    expect(canLeave(GUEST, 1)).toBeNull();
    expect(canLeave(null, 1)?.code).toBe("not_a_member");
  });

  it("guests cannot upload files", () => {
    expect(canUploadFile(ADMIN)).toBeNull();
    expect(canUploadFile(MEMBER)).toBeNull();
    expect(canUploadFile(GUEST)?.code).toBe("guest_read_only");
    expect(canUploadFile(null)?.code).toBe("not_a_member");
  });
});
