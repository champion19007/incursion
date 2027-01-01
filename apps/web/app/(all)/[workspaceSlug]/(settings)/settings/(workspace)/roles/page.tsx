// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { EUserPermissions, EUserPermissionsLevel } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { EmptyStateCompact } from "@incursion/propel/empty-state";
import { Checkbox } from "@incursion/ui";
import { agileInput } from "@/components/agile/primitives";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { WorkspacePageHead } from "@/components/core/page-title";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { attempt, usePlan, workspaceApi } from "@/components/pro/plan";
import { ProOnly } from "@/components/pro/pro-only";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD } from "@/components/settings/section";
import { useMember } from "@/hooks/store/use-member";
import { useUserPermissions } from "@/hooks/store/user";

type TRole = { id: string; name: string; permissions: string[]; members: string[] };

/** What a role can allow, besides viewing, which every member keeps (sync/agile.ts CAPABILITIES). */
const PERMISSIONS = {
  create_work: "Create work items",
  edit_work: "Edit work items",
  delete_work: "Delete work items",
  comment: "Comment",
  vote: "Vote",
  plan_sprints: "Plan cycles and sprints",
  manage_wiki: "Edit pages",
  view_reports: "See reports",
  export: "Export",
  configure: "Change project settings",
};

const WorkspaceRoles = observer(function WorkspaceRoles({ slug }: { slug: string }) {
  const {
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const saved = useSWR(
    ["workspace-roles", slug],
    async () => (await workspaceApi<{ roles: TRole[] }>(slug, "roles")).roles
  );
  const [draft, setDraft] = useState<TRole[] | null>(null);
  const [busy, setBusy] = useState(false);
  const roles = draft ?? saved.data;
  if (!roles) return <SettingsLoading error={saved.error} onRetry={saved.mutate} />;

  const addRole = () =>
    setDraft([
      ...roles,
      { id: `role_${crypto.randomUUID().slice(0, 8)}`, name: "", permissions: ["view_work", "comment"], members: [] },
    ]);
  const change = (id: string, part: Partial<TRole>) =>
    setDraft(roles.map((role) => (role.id === id ? { ...role, ...part } : role)));
  // Admins can do everything and guests almost nothing, so only members take a role, one each.
  const free = (role: TRole) =>
    (workspaceMemberIds ?? []).filter(
      (id) =>
        getWorkspaceMemberDetails(id)?.role === EUserPermissions.MEMBER &&
        !roles.some((other) => other.id !== role.id && other.members.includes(id))
    );
  const save = async () => {
    setBusy(true);
    await attempt(async () => {
      const next = await workspaceApi<{ roles: TRole[] }>(slug, "roles", "PUT", {
        // Someone made an admin or removed since has no role here any more.
        roles: roles.map((role) => ({ ...role, members: role.members.filter((id) => free(role).includes(id)) })),
      });
      await saved.mutate(next.roles, { revalidate: false });
      setDraft(null);
    });
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-4">
      {roles.length === 0 && (
        <EmptyStateCompact
          assetKey="members"
          title="No roles yet"
          description="Without a role, members can create, edit and plan work in every project they belong to."
          actions={[{ label: "Add role", onClick: addRole }]}
          rootClassName={`${SETTINGS_CARD} py-10`}
        />
      )}
      {roles.map((role) => (
        <fieldset key={role.id} className="flex flex-col gap-4 rounded-xl border border-subtle bg-layer-2 p-4">
          <legend className="sr-only">{role.name || "New role"}</legend>
          <div className="flex items-center gap-2">
            <input
              aria-label="Role name"
              placeholder="Role name, for example Reviewer"
              maxLength={80}
              value={role.name}
              onChange={(event) => change(role.id, { name: event.target.value })}
              className={agileInput}
            />
            <Button
              variant="secondary"
              size="xl"
              className="shrink-0"
              onClick={() => setDraft(roles.filter((one) => one.id !== role.id))}
            >
              Remove
            </Button>
          </div>
          <p className="text-13 font-medium text-primary">People with this role can</p>
          <div className="grid gap-2 text-13 text-secondary sm:grid-cols-2">
            {Object.entries(PERMISSIONS).map(([permission, label]) => (
              <label key={permission} className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  checked={role.permissions.includes(permission)}
                  onChange={(event) =>
                    change(role.id, {
                      permissions: event.target.checked
                        ? [...role.permissions, permission]
                        : role.permissions.filter((one) => one !== permission),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3 border-t border-subtle pt-4 text-13">
            <span className="font-medium text-primary">People</span>
            <MemberDropdown
              multiple
              memberIds={free(role)}
              value={role.members}
              onChange={(members) => change(role.id, { members })}
              buttonVariant="border-with-text"
              placeholder="Choose members"
              showUserDetails
            />
          </div>
        </fieldset>
      ))}
      <div className="flex gap-2">
        {roles.length > 0 && (
          <Button variant="secondary" size="lg" onClick={addRole}>
            Add role
          </Button>
        )}
        {draft && (
          <>
            <Button
              variant="primary"
              size="lg"
              loading={busy}
              disabled={roles.some((role) => !role.name.trim())}
              onClick={() => void save()}
            >
              Save
            </Button>
            <Button variant="secondary" size="lg" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </>
        )}
      </div>
    </div>
  );
});

function RolesPage() {
  const slug = useParams().workspaceSlug?.toString() ?? "";
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const { has } = usePlan(slug);
  if (workspaceUserInfo && !allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.WORKSPACE))
    return <NotAuthorizedView />;
  return (
    <SettingsContentWrapper>
      <WorkspacePageHead title="Roles" />
      <div className="flex w-full flex-col gap-6">
        <SettingsHeading
          title="Roles"
          description={`Limit what some members can do, in every project at once.${has("workspace_roles") ? " A role set inside a project wins over the one here." : ""}`}
        />
        <ProOnly workspaceSlug={slug} feature="workspace_roles">
          <WorkspaceRoles slug={slug} />
        </ProOnly>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(RolesPage);
