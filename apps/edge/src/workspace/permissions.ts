// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors
// Copyright (c) 2023-present Plane Software, Inc. and contributors

// Workspace permission rules.
// Each function returns null when allowed, otherwise an error code.

export const ROLE = { ADMIN: 20, MEMBER: 15, GUEST: 5 } as const;
export type TRole = (typeof ROLE)[keyof typeof ROLE];

/** Whether this is one of the three roles: admin, member or guest. */
export const isRole = (value: unknown): value is TRole =>
  value === ROLE.ADMIN || value === ROLE.MEMBER || value === ROLE.GUEST;

export type TDenied = { status: number; code: string };
const deny = (status: number, code: string): TDenied => ({ status, code });

/** Any member (admin, member, guest) may read the workspace and its member list. */
export const canViewWorkspace = (actorRole: TRole | null): TDenied | null =>
  actorRole === null ? deny(403, "not_a_member") : null;

/** Guests see members without email addresses. */
export const canSeeMemberEmails = (actorRole: TRole) => actorRole > ROLE.GUEST;

/** Only admins invite; nobody may grant a role above their own. */
export const canAddMember = (actorRole: TRole | null, newRole: unknown): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole !== ROLE.ADMIN) return deny(403, "admin_required");
  if (!isRole(newRole)) return deny(400, "invalid_role");
  if (newRole > actorRole) return deny(403, "role_above_own");
  return null;
};

/** Only admins change roles, and never their own. */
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

/** Only admins remove members; not themselves (use leave) and not anyone above them. */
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

/** Anyone may leave, except the only admin. */
export const canLeave = (actorRole: TRole | null, adminCount: number): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole === ROLE.ADMIN && adminCount <= 1) return deny(400, "last_admin");
  return null;
};

/** Files: admins and members may upload; guests may not. */
export const canUploadFile = (actorRole: TRole | null): TDenied | null => {
  if (actorRole === null) return deny(403, "not_a_member");
  if (actorRole < ROLE.MEMBER) return deny(403, "guest_read_only");
  return null;
};

// Projects. `ws` is the actor's workspace role, `pr` their project role (null: not a member).

/** Workspace admins and members. */
export const canCreateProject = (ws: TRole | null): TDenied | null => {
  if (ws === null) return deny(403, "not_a_member");
  if (ws < ROLE.MEMBER) return deny(403, "member_required");
  return null;
};

/** Workspace admin or project admin. */
export const canEditProject = (ws: TRole | null, pr: TRole | null): TDenied | null =>
  ws === ROLE.ADMIN || pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** Projects are listed to every workspace member when public (network 2), else to their members. */
export const canSeeProject = (ws: TRole | null, pr: TRole | null, network: number) =>
  ws !== null && (pr !== null || network === 2);

/** Anything inside a project (members, states, labels) is visible to its members. */
export const canSeeProjectContent = (pr: TRole | null) => pr !== null;

/**
 * Joining a public project yourself ("Join"): workspace members and admins may add
 * themselves to a project open to the workspace, as a member. Guests may not.
 */
export const canJoinProject = (ws: TRole | null, network: number, role: unknown): TDenied | null => {
  if (network !== 2) return deny(403, "project_not_public");
  if (ws === null || ws < ROLE.MEMBER) return deny(403, "member_required");
  if (role !== ROLE.MEMBER) return deny(400, "join_as_member");
  return null;
};

/** Project admin. The new role may not exceed the person's workspace role. */
export const canAddProjectMember = (pr: TRole | null, targetWs: TRole | null, role: TRole): TDenied | null => {
  if (pr !== ROLE.ADMIN) return deny(403, "project_admin_required");
  if (targetWs === null) return deny(400, "not_a_workspace_member");
  if (role > targetWs) return deny(400, "role_above_workspace_role");
  return null;
};

/** Admins change roles, not their own (workspace admins may), capped as above. */
export const canChangeProjectRole = (
  actorId: string,
  ws: TRole | null,
  pr: TRole | null,
  targetId: string,
  targetWs: TRole | null,
  role: TRole
): TDenied | null => {
  const workspaceAdmin = ws === ROLE.ADMIN;
  if (actorId === targetId && !workspaceAdmin) return deny(400, "cannot_change_own_role");
  if (pr !== ROLE.ADMIN && !workspaceAdmin) return deny(403, "project_admin_required");
  if (targetWs === null || role > targetWs) return deny(400, "role_above_workspace_role");
  return null;
};

/** Project admin removes others; anyone may leave; never the last admin. */
export const canRemoveProjectMember = (
  actorId: string,
  pr: TRole | null,
  targetId: string,
  targetPr: TRole | null,
  projectAdmins: number
): TDenied | null => {
  if (actorId !== targetId && pr !== ROLE.ADMIN) return deny(403, "project_admin_required");
  if (targetPr === ROLE.ADMIN && projectAdmins <= 1) return deny(400, "last_project_admin");
  return null;
};

/**
 * Project admin only, for creating, changing and deleting states.
 */
export const canManageStates = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** Project admin only. */
export const canManageLabels = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** Guests see only their own work items unless the project allows more. */
export const canSeeWorkItem = (pr: TRole | null, guestViewAll: boolean, isCreator: boolean) =>
  pr !== null && (pr > ROLE.GUEST || guestViewAll || isCreator);

/** Admins and members. */
export const canCreateWorkItem = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  if (pr < ROLE.MEMBER) return deny(403, "member_required");
  return null;
};

/** Admins, members, or the creator. */
export const canUpdateWorkItem = (pr: TRole | null, isCreator: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr >= ROLE.MEMBER || isCreator ? null : deny(403, "member_required");
};

/** Admins or the creator. */
export const canDeleteWorkItem = (pr: TRole | null, isCreator: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN || isCreator ? null : deny(403, "admin_or_creator_required");
};

/** Any project role, on a work item the actor can see. */
export const canComment = (pr: TRole | null, canSeeItem: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return canSeeItem ? null : deny(403, "cannot_see_work_item");
};

/** Project admin or the comment's author. */
export const canEditComment = (pr: TRole | null, isAuthor: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN || isAuthor ? null : deny(403, "admin_or_author_required");
};

// Cycles and modules
// Every project member sees
// them; admins and members create and change them and move work items in and out; project
// admins or the creator delete them.

export const canManagePlanning = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN || pr === ROLE.MEMBER ? null : deny(403, "member_required");

export const canDeletePlanning = (pr: TRole | null, isCreator: boolean): TDenied | null =>
  pr !== null && (pr === ROLE.ADMIN || isCreator) ? null : deny(403, "project_admin_or_creator_required");

// Saved views
// Any project member saves views; only the creator edits one; a project admin or
// the creator deletes it. Public views are seen by project members (guests only with "view
// all"); private views only by their owner.

export const canCreateView = (pr: TRole | null): TDenied | null =>
  pr === null ? deny(403, "project_member_required") : null;

export const canEditView = (isCreator: boolean): TDenied | null => (isCreator ? null : deny(403, "creator_required"));

export const canSeeView = (pr: TRole | null, guestViewAll: boolean, isPublic: boolean, isOwner: boolean) =>
  pr !== null && (isOwner || (isPublic && (pr !== ROLE.GUEST || guestViewAll)));

// Planning tools
// Goals, key results, ideas and boards: project admins
// and members see and add them; guests do not use them. The creator or a project admin changes
// one. A goal's key results follow the goal's rule; a card follows its own creator.

export const canSeePlanningTools = (pr: TRole | null) => pr === ROLE.ADMIN || pr === ROLE.MEMBER;

export const canAddPlanningItem = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return canSeePlanningTools(pr) ? null : deny(403, "member_required");
};

export const canEditPlanningItem = (pr: TRole | null, isCreator: boolean): TDenied | null =>
  pr === ROLE.ADMIN || isCreator ? null : deny(403, "admin_or_creator_required");

// Agile configuration
// Project admins and members read it (see
// canSeePlanningTools); only project admins change it.

export const canConfigureAgile = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  if (pr === ROLE.GUEST) return deny(403, "member_required");
  return pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");
};

// Budget and costs
// Only project admins see or change the budget, cost rates and expenses.

export const canSeeCosts = (pr: TRole | null) => pr === ROLE.ADMIN;

export const canManageCosts = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");
};
