/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Instance, user and workspace endpoints, answered from the edge API and this browser's
// preferences. Profile settings Plane keeps on the server (theme, last workspace, onboarding)
// are per-browser on edge for now.

import { notFound, route, type TEdgeContext } from "./router";
import { EdgeHttpError, type TEdgeMember, type TEdgeUser, type TEdgeWorkspace } from "./session";
import { timezoneList } from "./timezones";

const bodyOf = (body: unknown): Record<string, unknown> =>
  body && typeof body === "object" ? (body as Record<string, unknown>) : {};
const NOW = () => new Date().toISOString();

route("GET", "/api/instances", async (_request, context) => {
  const auth = await context.api.authConfig().catch(() => ({ allowSignup: false, googleEnabled: false }));
  return {
    instance: {
      id: "edge",
      instance_name: "Qwertyqas",
      is_setup_done: true,
      is_activated: true,
      is_signup_screen_visited: true,
      is_telemetry_enabled: false,
      is_support_required: false,
      is_verified: true,
      workspaces_exist: true,
      current_version: "edge",
      latest_version: "edge",
    },
    config: {
      // The sign-in screen hides "Sign up" when the Worker takes no new accounts.
      enable_signup: auth.allowSignup,
      is_workspace_creation_disabled: false,
      is_google_enabled: auth.googleEnabled,
      is_github_enabled: false,
      is_gitlab_enabled: false,
      is_gitea_enabled: false,
      is_magic_login_enabled: false,
      is_email_password_enabled: true,
      is_smtp_configured: false,
      has_unsplash_configured: false,
      has_llm_configured: false,
      is_self_managed: true,
      github_app_name: undefined,
      slack_client_id: undefined,
      posthog_api_key: undefined,
      posthog_host: undefined,
      file_size_limit: 5_242_880,
      app_base_url: undefined,
      space_base_url: undefined,
      admin_base_url: undefined,
    },
  };
});

// Django's sign-in forms ask for a CSRF token; edge uses a same-origin check instead.
route("GET", "/auth/get-csrf-token", () => ({ csrf_token: "edge" }));

// Edge does not reveal whether an address has an account. The form follows the page it is on.
route("POST", "/auth/email-check", (_r, context) => ({
  existing: !context.currentPath().startsWith("/sign-up"),
  status: "CREDENTIAL",
}));

// ---------------------------------------------------------------- user

const toUser = (me: TEdgeUser, context: TEdgeContext) => ({
  id: me.id,
  email: me.email,
  display_name: me.displayName,
  first_name: me.displayName,
  last_name: "",
  avatar: "",
  avatar_url: "",
  cover_image_url: null,
  date_joined: NOW(),
  is_active: true,
  is_bot: false,
  is_email_verified: true,
  is_password_autoset: !me.hasPassword,
  is_tour_completed: true,
  mobile_number: null,
  last_workspace_id: context.prefs.get<string>("last_workspace_id") ?? "",
  user_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  username: me.email,
  last_login_medium: "email",
  theme: { theme: context.prefs.get<{ theme?: { theme?: string } }>("profile")?.theme?.theme ?? "system" },
});

const profileOf = (me: TEdgeUser, context: TEdgeContext) => ({
  id: me.id,
  user: me.id,
  role: undefined,
  last_workspace_id: context.prefs.get<string>("last_workspace_id"),
  theme: { theme: "system" },
  onboarding_step: { workspace_join: true, profile_complete: true, workspace_create: true, workspace_invite: true },
  is_onboarded: true,
  is_tour_completed: true,
  use_case: undefined,
  billing_address_country: undefined,
  billing_address: undefined,
  has_billing_address: false,
  has_marketing_email_consent: false,
  language: "en",
  start_of_the_week: 0,
  created_at: NOW(),
  updated_at: NOW(),
  ...context.prefs.get<object>("profile"),
});

route("GET", "/api/users/me", async (_r, context) => toUser(await context.api.me(), context));
route("GET", "/api/users/me/profile", async (_r, context) => profileOf(await context.api.me(), context));
route("PATCH", "/api/users/me/profile", async (request, context) => {
  context.prefs.set("profile", { ...context.prefs.get<object>("profile"), ...bodyOf(request.body) });
  return profileOf(await context.api.me(), context);
});
// The profile form sends first, last and display names; edge keeps one name, so whichever of them
// the person changed becomes it.
route("PATCH", "/api/users/me", async (request, context) => {
  const me = await context.api.me();
  const input = bodyOf(request.body);
  const full = [input.first_name, input.last_name]
    .filter((v) => typeof v === "string")
    .join(" ")
    .trim();
  const display = typeof input.display_name === "string" ? input.display_name.trim() : "";
  const name = [display, full].find((candidate) => candidate && candidate !== me.displayName);
  return toUser(name ? await context.api.renameMe(name) : me, context);
});

route("GET", "/api/users/me/settings", async (_r, context) => {
  const me = await context.api.me();
  const workspaces = await context.api.workspaces();
  const lastSlug = context.prefs.get<string>("last_workspace_slug");
  const last = workspaces.find((w) => w.slug === lastSlug) ?? workspaces[0];
  return {
    id: me.id,
    email: me.email,
    workspace: {
      last_workspace_id: last?.id,
      last_workspace_slug: last?.slug,
      last_workspace_name: last?.name,
      last_workspace_logo: undefined,
      fallback_workspace_id: workspaces[0]?.id,
      fallback_workspace_slug: workspaces[0]?.slug,
      invites: 0,
    },
  };
});

// ---------------------------------------------------------------- workspaces

const toWorkspace = (workspace: TEdgeWorkspace) => ({
  id: workspace.id,
  slug: workspace.slug,
  name: workspace.name,
  url: "",
  logo_url: null,
  owner: {},
  created_at: NOW(),
  updated_at: NOW(),
  created_by: "",
  updated_by: "",
  organization_size: "",
  timezone: "UTC",
  role: workspace.role,
});

route("GET", "/api/users/me/workspaces", async (_r, context) => (await context.api.workspaces()).map(toWorkspace));
route("GET", "/api/users/me/workspaces/invitations", () => []);

route("GET", "/api/workspaces/:slug", async (_r, context, { slug }) => {
  const workspace = (await context.api.workspaces()).find((w) => w.slug === slug) ?? notFound("workspace");
  context.prefs.set("last_workspace_slug", workspace.slug);
  context.prefs.set("last_workspace_id", workspace.id);
  return toWorkspace(workspace);
});

route("POST", "/api/workspaces", async (request, context) => {
  const body = bodyOf(request.body);
  const workspace = await context.api.createWorkspace(String(body.slug ?? ""), String(body.name ?? ""));
  return toWorkspace(workspace);
});

// Taken slugs can only be checked by trying; creation reports a clash.
route("GET", "/api/workspace-slug-check", () => ({ status: true }));

const toMember = (member: TEdgeMember) => ({
  id: member.userId,
  member: {
    id: member.userId,
    display_name: member.displayName,
    first_name: member.displayName,
    last_name: "",
    avatar: "",
    avatar_url: "",
    email: member.email,
    is_bot: false,
  },
  role: member.role,
  display_name: member.displayName,
  email: member.email,
  is_active: true,
});

route("GET", "/api/workspaces/:slug/members", async (_r, context, { slug }) =>
  (await context.api.members(slug!)).map(toMember)
);

// The invite dialog: people with an account are added straight away; anyone else gets an email
// invitation and joins when they sign up (apps/edge/src/index.ts).
route("GET", "/api/workspaces/:slug/invitations", async (_r, context, { slug }) => {
  const workspace = (await context.api.workspaces()).find((w) => w.slug === slug);
  if (!workspace || workspace.role < 20) return [];
  return (await context.api.invitations(slug!)).map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    accepted: false,
    responded_at: null,
    message: "",
    token: "",
    invite_link: "",
    created_at: new Date(invitation.createdAt * 1000).toISOString(),
    created_by: invitation.invitedBy,
    workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, logo_url: "" },
  }));
});
route("DELETE", "/api/workspaces/:slug/invitations/:invitationId", async (_r, context, { slug, invitationId }) => {
  await context.api.cancelInvitation(slug!, invitationId!);
  return null;
});
route("POST", "/api/workspaces/:slug/invitations", async (request, context, { slug }) => {
  const emails = bodyOf(request.body).emails;
  const failed: string[] = [];
  for (const entry of Array.isArray(emails) ? (emails as { email?: string; role?: number }[]) : []) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one person at a time, each checked by the server
      await context.api.addMember(slug!, String(entry.email ?? ""), Number(entry.role ?? 15));
    } catch (error) {
      if (!(error instanceof EdgeHttpError)) throw error;
      if (error.status === 404) {
        // No account yet: invite by email instead.
        try {
          // oxlint-disable-next-line no-await-in-loop -- one person at a time
          await context.api.inviteByEmail(slug!, String(entry.email ?? ""), Number(entry.role ?? 15));
          continue;
        } catch (inviteError) {
          if (!(inviteError instanceof EdgeHttpError)) throw inviteError;
          failed.push(`${entry.email} (${String(inviteError.data.error)})`);
          continue;
        }
      }
      failed.push(`${entry.email} (${String(error.data.error)})`);
    }
  }
  if (failed.length > 0) {
    throw new EdgeHttpError(400, {
      error: `Could not add: ${failed.join(", ")}.`,
    });
  }
  return { message: "Members added or invited" };
});

route("GET", "/api/workspaces/:slug/workspace-members/me", async (_r, context, { slug }) => {
  const me = await context.api.me();
  const workspace = (await context.api.workspaces()).find((w) => w.slug === slug);
  if (!workspace) throw new EdgeHttpError(403, { error: "not_a_member" });
  return {
    id: me.id,
    member: me.id,
    workspace: workspace.id,
    role: workspace.role,
    company_role: null,
    view_props: {},
    default_props: {},
    draft_issue_count: 0,
    created_at: NOW(),
    updated_at: NOW(),
    created_by: me.id,
    updated_by: me.id,
  };
});

// ---------------------------------------------------------------- features not on edge yet
// Answered empty so the screens around them work; each gains real data in its phase.

// Stock cover images need an Unsplash key, which edge does not have; uploads still work.
route("GET", "/api/unsplash", () => []);
// Settings > Notifications: which kinds of email digest this person gets (stored on the server).
route("GET", "/api/users/me/notification-preferences", (_r, context) => context.api.emailPreferences());
route("PATCH", "/api/users/me/notification-preferences", (request, context) =>
  context.api.setEmailPreferences((request.body ?? {}) as Record<string, unknown>)
);
// Without these the screens show their loading placeholders forever.
route("GET", "/api/workspaces/:slug/webhooks", () => []);
route("GET", "/api/workspaces/:slug/views", () => []);
route("GET", "/api/workspaces/:slug/export-issues", () => ({
  count: 0,
  extra_stats: null,
  next_cursor: "",
  next_page_results: false,
  prev_cursor: "",
  prev_page_results: false,
  results: [],
  total_pages: 0,
}));
route("GET", "/api/timezones", () => timezoneList());

// Sidebar layout is a per-user preference: kept in this browser.
route(
  "GET",
  "/api/workspaces/:slug/sidebar-preferences",
  (_r, context, { slug }) => context.prefs.get(`sidebar:${slug}`) ?? {}
);
route("PATCH", "/api/workspaces/:slug/sidebar-preferences", (request, context, { slug }) => {
  const next = { ...context.prefs.get<object>(`sidebar:${slug}`), ...bodyOf(request.body) };
  context.prefs.set(`sidebar:${slug}`, next);
  return next;
});
route("PATCH", "/api/workspaces/:slug/sidebar-preferences/:key", (request, context, { slug, key }) => {
  const next = { ...context.prefs.get<Record<string, unknown>>(`sidebar:${slug}`), [key!]: bodyOf(request.body) };
  context.prefs.set(`sidebar:${slug}`, next);
  return next[key!];
});
