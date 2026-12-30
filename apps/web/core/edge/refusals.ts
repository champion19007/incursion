/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/** Why the server said no, for each code it answers with that people can run into. */
const REFUSALS: Record<string, string> = {
  // What someone may do
  admin_required: "Only workspace admins can do this.",
  admin_or_author_required: "Only the author or a project admin can do this.",
  admin_or_creator_required: "Only the person who created this or a project admin can do this.",
  approval_required: "This needs an approver. They have been asked, and can move it there.",
  creator_required: "Only the person who created this can do this.",
  guest_read_only: "Guests can look but not change this.",
  license_required: "Your workspace's plan does not include this.",
  member_required: "Guests cannot do this. Ask an admin to make you a member.",
  not_a_member: "You are not a member of this workspace.",
  not_a_project_member: "Join the project first.",
  owner_or_admin_required: "Only the owner or an admin can do this.",
  owner_required: "Only the owner can do this.",
  page_read_only: "You can read this doc but not change it.",
  project_access_denied: "You do not have access to this project.",
  project_admin_or_creator_required: "Only the person who created this or a project admin can do this.",
  project_admin_required: "Only project admins can do this.",
  project_member_required: "Only project members can do this.",
  project_not_public: "This project is private. Ask one of its admins to add you.",
  // Members and roles
  already_a_member: "They are already a member.",
  cannot_change_own_role: "You cannot change your own role. Ask another admin.",
  last_admin: "You are the only admin. Make someone else an admin first.",
  last_project_admin: "This is the project's only admin. Make someone else an admin first.",
  new_owner_must_be_admin: "Make them an admin first.",
  not_a_workspace_member: "Add them to the workspace first.",
  own_watch_level_only: "You can only choose your own notifications.",
  role_above_own: "You cannot give a role higher than your own.",
  role_above_workspace_role: "A project role cannot be higher than the person's workspace role.",
  too_many_invitations: "There are too many open invitations. Withdraw some first.",
  use_leave: "To remove yourself, choose Leave.",
  // Names already used
  identifier_taken: "Another project already uses this ID.",
  name_taken: "That name is already used. Choose another.",
  slug_taken: "That address is already used. Choose another.",
  // Work
  already_in_intake: "This item is already in Intake.",
  cannot_delete_triage_state: "Intake uses this state, so it cannot be deleted.",
  cycle_archived: "This cycle is archived. Choose another.",
  cycle_completed: "This cycle has ended. Choose one that has not.",
  cycle_not_finished: "Only a cycle that has ended can be archived.",
  default_state: "New items start in this state. Choose another default first.",
  intake_disabled: "Intake is off for this project.",
  project_has_no_default_state: "This project has no default state. Choose one in its settings.",
  relation_exists: "These two items are already linked.",
  state_in_use: "Some work items are in this state. Move them first.",
  // Docs
  archive_first: "Archive it before deleting it.",
  page_archived: "Restore the doc first.",
  page_locked: "Unlock the doc first.",
  // Limits
  rate_limited: "Too many tries. Wait a minute and try again.",
  too_many_api_tokens: "You have the most API tokens allowed. Delete one first.",
  too_many_requests: "Too many tries. Wait a minute and try again.",
  too_many_workspaces: "You have the most workspaces allowed.",
};

/** The sentence for a refusal code, or undefined for one nobody has explained. */
export const refusalText = (code: string): string | undefined =>
  code.startsWith("role_forbids_")
    ? `Your project role does not permit ${code.slice("role_forbids_".length).replaceAll("_", " ")}.`
    : REFUSALS[code];

const isCode = (text: unknown): text is string => typeof text === "string" && /^[a-z]+(_[a-z]+)+$/.test(text);

/**
 * A refusal as the screens get it: `error` and `detail` are a sentence they can show, and `code` is for a
 * screen that treats one refusal differently. Replies that already hold a sentence are left alone.
 */
export const explained = (data: Record<string, unknown>): Record<string, unknown> => {
  const code = data.error;
  if (!isCode(code)) return data;
  // A route may have said it better itself; "due_date: invalid_field" is still a code.
  const said = typeof data.detail === "string" && !isCode(data.detail.split(": ").at(-1)) ? data.detail : undefined;
  const inWords = (text: string) => text.replaceAll("_", " ");
  const text =
    refusalText(code) ??
    said ??
    (typeof data.field === "string"
      ? `Check the ${inWords(data.field)}.`
      : `${code[0]!.toUpperCase()}${inWords(code.slice(1))}.`);
  return { ...data, code, error: text, detail: text };
};
