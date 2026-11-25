/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { APIService } from "@/services/api.service";
import { API_BASE_URL } from "@plane/constants";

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
  { value: "involved", label: "When I'm involved (created, assigned, commented or following)" },
  { value: "all", label: "All activity in this project" },
  { value: "none", label: "Nothing, except @mentions and items I follow" },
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
    <div className="mt-8 flex flex-col gap-1 border-t border-subtle pt-6">
      <h4 className="text-13 font-medium">My notifications for this project</h4>
      <p className="text-12 text-secondary">Your own choice; it changes nothing for anyone else.</p>
      <select
        aria-label="Notifications for this project"
        value={watch.data.watch_level}
        onChange={(e) => void change(e.target.value as TLevel)}
        className="mt-2 max-w-md rounded-sm border border-subtle bg-surface-1 px-2 py-1.5 text-13"
      >
        {LEVELS.map((level) => (
          <option key={level.value} value={level.value}>
            {level.label}
          </option>
        ))}
      </select>
    </div>
  );
}
