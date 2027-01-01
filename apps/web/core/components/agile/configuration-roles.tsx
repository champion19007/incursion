// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import type { AgileConfiguration } from "@/services/agile.service";
import { agileField, agileInput } from "./primitives";

type Role = AgileConfiguration["roles"][number];
const MEMBER = 15;
const PERMISSIONS = [
  "view_work",
  "create_work",
  "edit_work",
  "delete_work",
  "comment",
  "vote",
  "plan_sprints",
  "manage_wiki",
  "view_reports",
  "export",
];
const check = "size-3.5 shrink-0 accent-(--bg-accent-primary)";
const toggled = (list: string[], value: string) =>
  list.includes(value) ? list.filter((other) => other !== value) : [...list, value];

/** Narrower roles for members: what each may do, and who has it. A member has one role at most. */
export function AgileRoles({
  config,
  disabled,
  onChange,
}: {
  config: AgileConfiguration;
  disabled: boolean;
  onChange: (roles: Role[]) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const members = config.members.filter((member) => member.role === MEMBER);
  const update = (role: Role, part: Partial<Role>) =>
    onChange(config.roles.map((other) => (other.id === role.id ? { ...other, ...part } : other)));
  return (
    <>
      {config.roles.length === 0 && (
        <p className="px-4 py-4 text-13 text-secondary">{t("agile.config.none_configured")}</p>
      )}
      {config.roles.map((role) => (
        <details key={role.id} className="group/role">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 text-13 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-secondary transition-transform group-open/role:rotate-90" />
            <span className="font-medium text-primary">{role.name}</span>
            <span className="text-secondary">{t("agile.admin.members_count", { count: role.members.length })}</span>
          </summary>
          <fieldset disabled={disabled} className="flex flex-col gap-5 px-4 pt-1 pb-4 pl-10">
            <label className={`${agileField} max-w-72`}>
              {t("agile.admin.role_name")}
              <input
                className={agileInput}
                value={role.name}
                maxLength={80}
                onChange={(event) => update(role, { name: event.target.value })}
              />
            </label>
            <div>
              <h3 className="mb-1 text-13 font-medium text-primary">{t("agile.config.can")}</h3>
              <div className="grid sm:grid-cols-2">
                {PERMISSIONS.map((permission) => (
                  <label key={permission} className="flex min-h-8 items-center gap-2 text-13 text-primary">
                    <input
                      type="checkbox"
                      className={check}
                      // Everyone in the project can see its work.
                      disabled={permission === "view_work"}
                      checked={role.permissions.includes(permission)}
                      onChange={() => update(role, { permissions: toggled(role.permissions, permission) })}
                    />
                    {t(`agile.admin.permissions.${permission}`)}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h3 className="mb-1 text-13 font-medium text-primary">{t("agile.admin.assigned_members")}</h3>
              {members.length === 0 && <p className="text-13 text-secondary">{t("agile.admin.invite_hint")}</p>}
              <div className="grid sm:grid-cols-2">
                {members.map((member) => {
                  const other = config.roles.find((entry) => entry !== role && entry.members.includes(member.id));
                  return (
                    <label key={member.id} className="flex min-h-8 items-center gap-2 text-13 text-primary">
                      <input
                        type="checkbox"
                        className={check}
                        disabled={!!other}
                        checked={role.members.includes(member.id)}
                        onChange={() => update(role, { members: toggled(role.members, member.id) })}
                      />
                      {member.name}
                      {other && <span className="text-12 text-secondary">{other.name}</span>}
                    </label>
                  );
                })}
              </div>
            </div>
            <Button
              type="button"
              variant="error-outline"
              size="lg"
              className="self-start"
              onClick={() => onChange(config.roles.filter((other) => other.id !== role.id))}
            >
              {t("agile.admin.remove_role")}
            </Button>
          </fieldset>
        </details>
      ))}
      <form
        className="flex items-center gap-2 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onChange([
            ...config.roles,
            {
              id: `role_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`,
              name: name.trim(),
              permissions: ["view_work"],
              members: [],
            },
          ]);
          setName("");
        }}
      >
        <input
          className={agileInput}
          aria-label={t("agile.admin.new_role")}
          placeholder={t("agile.admin.new_role")}
          value={name}
          maxLength={80}
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          variant="secondary"
          size="xl"
          disabled={disabled || !name.trim() || config.roles.length >= 30}
        >
          {t("agile.admin.add_role")}
        </Button>
      </form>
    </>
  );
}
