// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { MAX_SLA_HOURS, SLA_AT_RISK_SHARE, SLA_PRIORITIES, type TSlaHours, type TSlaPriority } from "@plane/edge-sync";
import { PriorityIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { ToggleSwitch } from "@plane/ui";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
import { ProOnly } from "@/components/pro/pro-only";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
import { useProject } from "@/hooks/store/use-project";
import { useUserPermissions } from "@/hooks/store/user";
import type { Route } from "./+types/page";

/** What turning SLAs on starts with; each can be changed or cleared. */
const STARTER_RULES: TSlaHours = { urgent: 4, high: 24, medium: 72 };

/** "4 hours" or "3 days": days when the hours are whole days. */
const toDraft = (hours: number | undefined) =>
  hours === undefined
    ? { amount: "", unit: "hours" as const }
    : hours % 24 === 0
      ? { amount: String(hours / 24), unit: "days" as const }
      : { amount: String(hours), unit: "hours" as const };

type TDraft = ReturnType<typeof toDraft>;

const RuleRow = observer(function RuleRow(props: {
  priority: TSlaPriority;
  hours: number | undefined;
  disabled: boolean;
  onSave: (hours: number | undefined) => Promise<void>;
}) {
  const { priority, hours, disabled, onSave } = props;
  const [draft, setDraft] = useState<TDraft>(toDraft(hours));

  const save = async (next: TDraft) => {
    setDraft(next);
    if (next.amount.trim() === "") return onSave(undefined);
    const value = Number(next.amount) * (next.unit === "days" ? 24 : 1);
    if (!Number.isInteger(value) || value < 1 || value > MAX_SLA_HOURS) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Choose 1 hour to 365 days", message: "Leave it empty for no SLA." });
      setDraft(toDraft(hours));
      return;
    }
    if (value !== hours) await onSave(value);
  };

  return (
    <tr className="border-t border-subtle">
      <td className="py-2.5 pr-4">
        <span className="flex items-center gap-2 text-body-sm-medium capitalize">
          <PriorityIcon priority={priority} size={14} />
          {priority}
        </span>
      </td>
      <td className="py-2.5">
        <span className="flex items-center gap-2 text-body-sm-regular text-secondary">
          within
          <input
            type="number"
            min={1}
            aria-label={`${priority} SLA`}
            placeholder="No SLA"
            value={draft.amount}
            disabled={disabled}
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            onBlur={() => void save(draft)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="w-24 rounded-sm border border-subtle bg-surface-1 px-2 py-1 text-primary"
          />
          <select
            aria-label={`${priority} SLA unit`}
            value={draft.unit}
            disabled={disabled}
            onChange={(e) => void save({ ...draft, unit: e.target.value as TDraft["unit"] })}
            className="rounded-sm border border-subtle bg-surface-1 px-2 py-1 text-primary"
          >
            <option value="hours">hours</option>
            <option value="days">days</option>
          </select>
        </span>
      </td>
    </tr>
  );
});

function SlaSettingsPage({ params }: Route.ComponentProps) {
  const { workspaceSlug, projectId } = params;
  const { currentProjectDetails, getProjectById, updateProject } = useProject();
  const { workspaceUserInfo, allowPermissions } = useUserPermissions();
  const isAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT);
  const rules = getProjectById(projectId)?.sla_hours ?? {};
  const enabled = Object.keys(rules).length > 0;

  if (workspaceUserInfo && !isAdmin) return <NotAuthorizedView />;

  const save = async (next: TSlaHours) => {
    try {
      await updateProject(workspaceSlug, projectId, { sla_hours: next });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not save", message: "Please try again." });
    }
  };
  const saveRule = (priority: TSlaPriority) => (hours: number | undefined) => {
    const next = { ...rules };
    if (hours === undefined) delete next[priority];
    else next[priority] = hours;
    return save(next);
  };

  return (
    <SettingsContentWrapper>
      <PageHead title={currentProjectDetails?.name ? `${currentProjectDetails.name} - SLAs` : undefined} />
      <div className="flex w-full flex-col gap-8">
        <SettingsHeading
          title="Service level agreements"
          description="Promise how soon work of each priority gets done. The clock starts when a work item is created with, or moved to, a priority that has an SLA, and stops when it is completed or cancelled."
        />
        <ProOnly workspaceSlug={workspaceSlug} feature="sla">
          <SettingsBoxedControlItem
            title="Enable SLAs"
            description="Turns on late-work alerts for this project: in the app, by email and in Slack."
            toggle
            control={
              <ToggleSwitch
                value={enabled}
                disabled={!isAdmin}
                size="md"
                onChange={() => void save(enabled ? {} : STARTER_RULES)}
              />
            }
          />
          {enabled && (
            <>
              <section className="flex flex-col gap-2">
                <SettingsHeading
                  variant="section"
                  title="SLA per priority"
                  description="Leave a priority empty for no SLA. Changing a work item's priority restarts its clock."
                />
                <table className="w-full max-w-xl">
                  <tbody>
                    {SLA_PRIORITIES.map((priority) => (
                      <RuleRow
                        // Remount when the saved value changes, so the inputs show it.
                        key={`${priority}-${rules[priority] ?? ""}`}
                        priority={priority}
                        hours={rules[priority]}
                        disabled={!isAdmin}
                        onSave={saveRule(priority)}
                      />
                    ))}
                  </tbody>
                </table>
              </section>
              <section className="flex flex-col gap-2">
                <SettingsHeading variant="section" title="Alerts" />
                <ul className="flex list-disc flex-col gap-1 pl-5 text-body-xs-regular text-secondary">
                  <li>
                    At {SLA_AT_RISK_SHARE * 100}% of the time a work item is <strong>at risk</strong>; at 100% it has{" "}
                    <strong>missed its SLA</strong>. Its badge shows this on boards and lists.
                  </li>
                  <li>
                    Each time, its creator, assignees and followers get a notification, and an email if they get
                    notification emails.
                  </li>
                  <li>The project&apos;s connected Slack channels get a message.</li>
                </ul>
              </section>
            </>
          )}
        </ProOnly>
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(SlaSettingsPage);
