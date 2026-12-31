/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { SettingsControlItem } from "@/components/settings/control-item";
import { APIService } from "@/services/api.service";
import { API_BASE_URL } from "@incursion/constants";

type TLevel = "involved" | "all" | "none";

class WatchService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }
  async level(slug: string, projectId: string) {
    return (await this.request({ method: "GET", url: `/api/workspaces/${slug}/projects/${projectId}/watch/` }))
      .data as {
      watch_level: TLevel;
    };
  }
  async setLevel(slug: string, projectId: string, level: TLevel) {
    await this.request({
      method: "PATCH",
      url: `/api/workspaces/${slug}/projects/${projectId}/watch/`,
      data: { watch_level: level },
    });
  }
}
const service = new WatchService();

const LEVELS: { value: TLevel; label: string }[] = [
  { value: "involved", label: "Work I'm part of" },
  { value: "all", label: "Everything in this project" },
  { value: "none", label: "Only @mentions and items I follow" },
];

/** Project settings: how much of this project's activity notifies me (my own choice). */
export function ProjectWatchSetting({ workspaceSlug, projectId }: { workspaceSlug: string; projectId: string }) {
  const watch = useSWR(["project-watch", workspaceSlug, projectId], () => service.level(workspaceSlug, projectId));

  const change = async (level: TLevel) => {
    try {
      await service.setLevel(workspaceSlug, projectId, level);
      await watch.mutate({ watch_level: level }, { revalidate: false });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not save", message: "Please try again." });
    }
  };

  if (!watch.data) return null;
  return (
    <SettingsControlItem
      title="My notifications for this project"
      description="Work you are part of is what you created, are assigned, commented on or follow. Only you see this choice."
      control={
        <select
          aria-label="Notifications for this project"
          value={watch.data.watch_level}
          onChange={(e) => void change(e.target.value as TLevel)}
          className="h-9 max-w-64 rounded-lg border border-subtle bg-surface-1 px-2.5 text-13 text-primary"
        >
          {LEVELS.map((level) => (
            <option key={level.value} value={level.value}>
              {level.label}
            </option>
          ))}
        </select>
      }
    />
  );
}
