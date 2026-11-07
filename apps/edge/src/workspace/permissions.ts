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

// ---------------------------------------------------------------- projects (Django: app/views/project, state,
// issue, label, comment). `ws` is the actor's workspace role, `pr` their project role (null: not a member).

/** project/base.py create: workspace admins and members. */
export const canCreateProject = (ws: TRole | null): TDenied | null => {
  if (ws === null) return deny(403, "not_a_member");
  if (ws < ROLE.MEMBER) return deny(403, "member_required");
  return null;
};

/** project/base.py partial_update and destroy: workspace admin or project admin. */
export const canEditProject = (ws: TRole | null, pr: TRole | null): TDenied | null =>
  ws === ROLE.ADMIN || pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** Projects are listed to every workspace member when public (network 2), else to their members. */
export const canSeeProject = (ws: TRole | null, pr: TRole | null, network: number) =>
  ws !== null && (pr !== null || network === 2);

/** Anything inside a project (members, states, labels) is visible to its members. */
export const canSeeProjectContent = (pr: TRole | null) => pr !== null;

/** project/member.py create: project admin. The new role may not exceed the person's workspace role. */
export const canAddProjectMember = (pr: TRole | null, targetWs: TRole | null, role: TRole): TDenied | null => {
  if (pr !== ROLE.ADMIN) return deny(403, "project_admin_required");
  if (targetWs === null) return deny(400, "not_a_workspace_member");
  if (role > targetWs) return deny(400, "role_above_workspace_role");
  return null;
};

/** project/member.py partial_update: admins change roles, not their own (workspace admins may), capped as above. */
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

/** project/member.py destroy: project admin removes others; anyone may leave; never the last admin. */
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
 * state/base.py create/destroy: project admin. Django lets any role (even guests) *update* states,
 * which looks unintended; edge requires a project admin for updates too (see docs/edge-rewrite.md).
 */
export const canManageStates = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** issue/label.py: project admin only. */
export const canManageLabels = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");

/** issue/base.py list/retrieve: guests see only their own work items unless the project allows more. */
export const canSeeWorkItem = (pr: TRole | null, guestViewAll: boolean, isCreator: boolean) =>
  pr !== null && (pr > ROLE.GUEST || guestViewAll || isCreator);

/** issue/base.py create: admins and members. */
export const canCreateWorkItem = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  if (pr < ROLE.MEMBER) return deny(403, "member_required");
  return null;
};

/** issue/base.py partial_update: admins, members, or the creator. */
export const canUpdateWorkItem = (pr: TRole | null, isCreator: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr >= ROLE.MEMBER || isCreator ? null : deny(403, "member_required");
};

/** issue/base.py destroy: admins or the creator. */
export const canDeleteWorkItem = (pr: TRole | null, isCreator: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN || isCreator ? null : deny(403, "admin_or_creator_required");
};

/** issue/comment.py create: any project role, on a work item the actor can see. */
export const canComment = (pr: TRole | null, canSeeItem: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return canSeeItem ? null : deny(403, "cannot_see_work_item");
};

/** issue/comment.py partial_update/destroy: project admin or the comment's author. */
export const canEditComment = (pr: TRole | null, isAuthor: boolean): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN || isAuthor ? null : deny(403, "admin_or_author_required");
};

// ---------------------------------------------------------------- cycles and modules
// cycle/base.py, module/base.py, cycle/issue.py, module/issue.py: every project member sees
// them; admins and members create and change them and move work items in and out; project
// admins or the creator delete them.

export const canManagePlanning = (pr: TRole | null): TDenied | null =>
  pr === ROLE.ADMIN || pr === ROLE.MEMBER ? null : deny(403, "member_required");

export const canDeletePlanning = (pr: TRole | null, isCreator: boolean): TDenied | null =>
  pr !== null && (pr === ROLE.ADMIN || isCreator) ? null : deny(403, "project_admin_or_creator_required");

// ---------------------------------------------------------------- saved views
// view/base.py: any project member saves views; only the creator edits one; a project admin or
// the creator deletes it. Public views are seen by project members (guests only with "view
// all"); private views only by their owner.

export const canCreateView = (pr: TRole | null): TDenied | null =>
  pr === null ? deny(403, "project_member_required") : null;

export const canEditView = (isCreator: boolean): TDenied | null => (isCreator ? null : deny(403, "creator_required"));

export const canSeeView = (pr: TRole | null, guestViewAll: boolean, isPublic: boolean, isOwner: boolean) =>
  pr !== null && (isOwner || (isPublic && (pr !== ROLE.GUEST || guestViewAll)));

// ---------------------------------------------------------------- time tracking
// time_entry.py: project admins and members log time; guests do not use time tracking. People
// see their own entries; project admins also see everyone's. Only the person who logged an
// entry changes or deletes it, admins included ("members edit only their own time entries").

export const canLogTime = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr >= ROLE.MEMBER ? null : deny(403, "member_required");
};

export const canSeeTimeEntry = (pr: TRole | null, isOwner: boolean) =>
  pr === ROLE.ADMIN || (pr === ROLE.MEMBER && isOwner);

export const canEditTimeEntry = (isOwner: boolean): TDenied | null => (isOwner ? null : deny(403, "own_entries_only"));

// ---------------------------------------------------------------- planning tools
// Goals, key results, ideas and boards (planning.py, goal_metric.py, board.py): project admins
// and members see and add them; guests do not use them. The creator or a project admin changes
// one. A goal's key results follow the goal's rule; a card follows its own creator.

export const canSeePlanningTools = (pr: TRole | null) => pr === ROLE.ADMIN || pr === ROLE.MEMBER;

export const canAddPlanningItem = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return canSeePlanningTools(pr) ? null : deny(403, "member_required");
};

export const canEditPlanningItem = (pr: TRole | null, isCreator: boolean): TDenied | null =>
  pr === ROLE.ADMIN || isCreator ? null : deny(403, "admin_or_creator_required");

// ---------------------------------------------------------------- agile configuration
// agile.py AgileConfigurationEndpoint: project admins and members read it (see
// canSeePlanningTools); only project admins change it.

export const canConfigureAgile = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  if (pr === ROLE.GUEST) return deny(403, "member_required");
  return pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");
};

// ---------------------------------------------------------------- budget and costs
// cost.py: only project admins see or change the budget, cost rates and expenses.

export const canSeeCosts = (pr: TRole | null) => pr === ROLE.ADMIN;

export const canManageCosts = (pr: TRole | null): TDenied | null => {
  if (pr === null) return deny(403, "not_a_project_member");
  return pr === ROLE.ADMIN ? null : deny(403, "project_admin_required");
};
