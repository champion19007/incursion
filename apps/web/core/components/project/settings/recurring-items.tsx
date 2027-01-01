/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { observer } from "mobx-react";
import { CalendarClock, Trash2 } from "lucide-react";
import useSWR from "swr";
import { API_BASE_URL } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import { PriorityIcon } from "@incursion/propel/icons";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { CustomSelect } from "@incursion/ui";
import { renderFormattedDate } from "@incursion/utils";
import { askFirst } from "@/components/common/confirm";
import { SettingsHeading } from "@/components/settings/heading";
import { SettingsLoading } from "@/components/settings/loading";
import { SETTINGS_CARD } from "@/components/settings/section";
import { APIService } from "@/services/api.service";

class RecurringItemsService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async listItems(base: string): Promise<TRecurringItem[]> {
    return this.get(base)
      .then((res) => (res?.data as { items?: TRecurringItem[] } | undefined)?.items ?? [])
      .catch((error) => {
        const msg =
          error?.response?.data?.detail ??
          error?.response?.data?.error ??
          `Could not load recurring schedules (${error?.response?.status ?? "error"})`;
        throw new Error(String(msg));
      });
  }

  async createItem(base: string, body: { phrase: string; priority: TPriority }): Promise<unknown> {
    return this.post(base, body)
      .then((res) => res?.data)
      .catch((error) => {
        const msg = error?.response?.data?.detail ?? error?.response?.data?.error ?? "Request failed";
        throw new Error(String(msg));
      });
  }

  async updateItem(path: string, body: { enabled: boolean }): Promise<unknown> {
    return this.patch(path, body)
      .then((res) => res?.data)
      .catch((error) => {
        const msg = error?.response?.data?.detail ?? error?.response?.data?.error ?? "Request failed";
        throw new Error(String(msg));
      });
  }

  async deleteItem(path: string): Promise<unknown> {
    return this.delete(path)
      .then((res) => res?.data)
      .catch((error) => {
        const msg = error?.response?.data?.detail ?? error?.response?.data?.error ?? "Request failed";
        throw new Error(String(msg));
      });
  }
}

const recurringItemsService = new RecurringItemsService();

type TPriority = "urgent" | "high" | "medium" | "low" | "none";
type TFrequency = "daily" | "weekly" | "monthly";

type TRecurringItem = {
  id: string;
  name: string;
  priority: TPriority;
  frequency: TFrequency;
  interval: number;
  day_of_week: number | null;
  day_of_month: number | null;
  next_run_at: number;
  last_run_at: number | null;
  enabled: boolean;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const PRIORITIES: TPriority[] = ["urgent", "high", "medium", "low", "none"];

const describeSchedule = (item: TRecurringItem) => {
  const every = item.interval > 1 ? `Every ${item.interval}` : "Every";
  if (item.frequency === "daily") return item.interval > 1 ? `Every ${item.interval} days` : "Daily";
  if (item.frequency === "weekly") {
    const day = item.day_of_week !== null ? WEEKDAYS[item.day_of_week] : "";
    return day ? `${every} week${item.interval > 1 ? "s" : ""} on ${day}` : `${every} week`;
  }
  const dom = item.day_of_month ?? 1;
  return `${every} month${item.interval > 1 ? "s" : ""} on day ${dom}`;
};

/**
 * Project settings > Templates: Recurring work items that create items on a schedule
 * (for example, "every Monday: standup notes").
 */
export const ProjectRecurringItems = observer(function ProjectRecurringItems(props: {
  workspaceSlug: string;
  projectId: string;
}) {
  const { workspaceSlug, projectId } = props;
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/recurring-items`;

  const list = useSWR(projectId ? ["recurring-items", workspaceSlug, projectId] : null, async () =>
    recurringItemsService.listItems(base)
  );

  const [phrase, setPhrase] = useState("");
  const [priority, setPriority] = useState<TPriority>("none");
  const [creating, setCreating] = useState(false);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = phrase.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      await recurringItemsService.createItem(base, { phrase: trimmed, priority });
      await list.mutate();
      setPhrase("");
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Recurring work item scheduled" });
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not parse schedule",
        message: error instanceof Error ? error.message : "Try 'every Monday: standup notes'",
      });
    } finally {
      setCreating(false);
    }
  };

  const toggleEnabled = async (item: TRecurringItem) => {
    try {
      await recurringItemsService.updateItem(`${base}/${encodeURIComponent(item.id)}`, { enabled: !item.enabled });
      await list.mutate();
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not update schedule",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    }
  };

  const remove = async (item: TRecurringItem) => {
    const yes = await askFirst({
      title: "Delete recurring work item",
      content: `Stop creating "${item.name}"? Work items it already created stay.`,
      action: "Delete",
    });
    if (!yes) return;
    try {
      await recurringItemsService.deleteItem(`${base}/${encodeURIComponent(item.id)}`);
      await list.mutate();
    } catch (error) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not delete recurring item",
        message: error instanceof Error ? error.message : "Please try again.",
      });
    }
  };

  const items = list.data ?? [];

  return (
    <section className="space-y-4">
      <SettingsHeading
        variant="section"
        title="Recurring work items"
        description='Create work items automatically on a schedule, e.g. "every Monday: standup notes" or "every month on the 1st: billing check".'
      />

      <form onSubmit={(e) => void handleQuickAdd(e)} className="flex flex-wrap items-center gap-2">
        <div className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-subtle bg-surface-1 px-3 transition-colors focus-within:border-accent-strong focus-within:ring-2 focus-within:ring-accent-strong/20">
          <CalendarClock className="size-4 shrink-0 text-tertiary" aria-hidden="true" />
          <input
            type="text"
            data-inline-input
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder='every Monday: standup notes (or "daily: inbox zero")'
            aria-label="Recurring work item schedule"
            className="min-w-0 flex-1 border-0 bg-transparent text-13 text-primary placeholder:text-placeholder focus:outline-none focus-visible:outline-none"
          />
        </div>
        <CustomSelect
          value={priority}
          onChange={(val: TPriority) => setPriority(val)}
          label={
            <span className="flex items-center gap-1.5 capitalize">
              <PriorityIcon priority={priority} size={14} />
              {priority === "none" ? "No priority" : priority}
            </span>
          }
          input
          buttonClassName="h-9 gap-2 rounded-lg border-subtle bg-surface-1 px-3 py-0 text-13 font-normal text-primary"
          optionsClassName="min-w-40 text-13"
        >
          {PRIORITIES.map((p) => (
            <CustomSelect.Option key={p} value={p} className="text-13">
              <span className="flex items-center gap-1.5 capitalize">
                <PriorityIcon priority={p} size={14} />
                {p === "none" ? "No priority" : p}
              </span>
            </CustomSelect.Option>
          ))}
        </CustomSelect>
        <Button type="submit" variant="primary" size="lg" disabled={!phrase.trim() || creating}>
          {creating ? "Scheduling…" : "Add recurring item"}
        </Button>
      </form>

      {list.isLoading && items.length === 0 ? (
        <SettingsLoading rows={2} />
      ) : list.error ? (
        <SettingsLoading error={list.error} onRetry={list.mutate} />
      ) : items.length === 0 ? (
        <p className={`${SETTINGS_CARD} px-4 py-6 text-center text-13 text-secondary`}>
          No recurring work items yet. Type a day and a title above to schedule the first one.
        </p>
      ) : (
        <div className={SETTINGS_CARD}>
          {items.map((item) => (
            <div key={item.id} className="flex flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 items-center gap-2.5">
                <PriorityIcon priority={item.priority} size={14} className="shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-13 font-medium text-primary">{item.name}</div>
                  <div className="mt-1 text-13 text-secondary">
                    {describeSchedule(item)} ·{" "}
                    {item.enabled ? `Next on ${renderFormattedDate(new Date(item.next_run_at * 1000))}` : "Paused"}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center justify-end gap-2">
                <Button type="button" variant="secondary" size="lg" onClick={() => void toggleEnabled(item)}>
                  {item.enabled ? "Pause" : "Resume"}
                </Button>
                <button
                  type="button"
                  onClick={() => void remove(item)}
                  aria-label={`Delete ${item.name}`}
                  className="grid size-8 place-items-center rounded-md text-tertiary transition-colors hover:bg-layer-1 hover:text-danger-primary"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
});
