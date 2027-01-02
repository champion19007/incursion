/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import useSWR from "swr";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";

export type TSkill = { id: string; name: string; prompt: string; created_by: string };
/** GET /api/workspaces/:slug/agent-guide: what the team tells the agent. */
type TGuide = { instructions: string; skills: TSkill[] };

/** The instructions and skills of a workspace. Saving answers whether it worked, and says so if not. */
export const useAgentGuide = (workspaceSlug: string) => {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}`;
  const { data, error, mutate } = useSWR<TGuide>(workspaceSlug ? `${base}/agent-guide` : null, async (path: string) => {
    const response = await fetch(path, { credentials: "same-origin" });
    if (!response.ok) throw new Error("not loaded");
    return response.json();
  });

  const send = async (method: "POST" | "PUT" | "DELETE", path: string, body?: object) => {
    const response = await fetch(`${base}/${path}`, {
      method,
      credentials: "same-origin",
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
    }).catch(() => undefined);
    if (!response?.ok) {
      const isFull = response?.status === 409;
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Not saved",
        message: isFull ? "This workspace has 100 skills. Delete one first." : "Please try again.",
      });
    }
    await mutate().catch(() => undefined);
    return response?.ok === true;
  };

  return {
    guide: data,
    error,
    reload: mutate,
    setInstructions: (instructions: string) => send("PUT", "agent-guide", { instructions }),
    saveSkill: ({ id, name, prompt }: { id?: string; name: string; prompt: string }) =>
      send(id ? "PUT" : "POST", id ? `agent-skills/${id}` : "agent-skills", { name, prompt }),
    deleteSkill: (id: string) => send("DELETE", `agent-skills/${id}`),
  };
};
