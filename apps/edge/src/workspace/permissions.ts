// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Workspace permission rules, ported from the Django API
// (apps/api/plane/app/views/workspace/member.py, invite.py, app/permissions/base.py).
// Each function returns null when allowed, otherwise an error code.

export const ROLE = { ADMIN: 20, MEMBER: 15, GUEST: 5 } as const;
export type TRole = (typeof ROLE)[keyof typeof ROLE];

export const isRole = (value: unknown): value is TRole =>
  value === ROLE.ADMIN || value === ROLE.MEMBER || value === ROLE.GUEST;

export type TDenied = { status: number; code: string };
const deny = (status: number, code: string): TDenied => ({ status, code });

/** Any member (admin, member, guest) may read the workspace and its member list. */
export const canViewWorkspace = (actorRole: TRole | null): TDenied | null =>
  actorRole === null ? deny(403, "not_a_member") : null;

/** Guests see members without email addresses (Django: WorkSpaceMemberSerializer for role <= 5). */
export const canSeeMemberEmails = (actorRole: TRole) => actorRole > ROLE.GUEST;

/** Only admins invite; nobody may grant a role above their own (invite.py). */
export const canAddMember = (actorRole: TRole | null, newRole: unknown): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole !== ROLE.ADMIN) return deny(403, "admin_required");
  if (!isRole(newRole)) return deny(400, "invalid_role");
  if (newRole > actorRole) return deny(403, "role_above_own");
  return null;
};

/** Only admins change roles, and never their own (member.py partial_update). */
export const canChangeRole = (
  actorId: string,
  actorRole: TRole | null,
  targetId: string,
  targetRole: TRole | null,
  newRole: unknown
): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole !== ROLE.ADMIN) return deny(403, "admin_required");
  if (targetRole === null) return deny(404, "member_not_found");
  if (actorId === targetId) return deny(400, "cannot_change_own_role");
  if (!isRole(newRole)) return deny(400, "invalid_role");
  return null;
};

/** Only admins remove members; not themselves (use leave) and not anyone above them (member.py destroy). */
export const canRemoveMember = (
  actorId: string,
  actorRole: TRole | null,
  targetId: string,
  targetRole: TRole | null
): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole !== ROLE.ADMIN) return deny(403, "admin_required");
  if (targetRole === null) return deny(404, "member_not_found");
  if (actorId === targetId) return deny(400, "use_leave");
  if (targetRole > actorRole) return deny(403, "role_above_own");
  return null;
};

/** Anyone may leave, except the only admin (member.py leave). */
export const canLeave = (actorRole: TRole | null, adminCount: number): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole === ROLE.ADMIN && adminCount <= 1) return deny(400, "last_admin");
  return null;
};

/** Files: admins and members may upload; guests may not (phase 5 refines this per work item). */
export const canUploadFile = (actorRole: TRole | null): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole < ROLE.MEMBER) return deny(403, "guest_read_only");
  return null;
};
