/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { copyTextToClipboard } from "@plane/utils";

type Props = { workspaceSlug: string; projectId: string };

/** Project settings > General (admins): a secret address that creates work items from Zapier, Make, Sentry, forms. */
export function ProjectInboundWebhook({ workspaceSlug, projectId }: Props) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/inbound`;
  const state = useSWR(["inbound-hook", projectId], async () => {
    const response = await fetch(base, { credentials: "same-origin" });
    return response.ok ? ((await response.json()) as { enabled: boolean }) : null;
  });
  const [url, setUrl] = useState("");

  const create = async () => {
    const response = await fetch(base, { method: "POST", credentials: "same-origin" });
    if (!response.ok) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not created", message: "Only project admins can do this." });
      return;
    }
    setUrl(((await response.json()) as { url: string }).url);
    await state.mutate();
  };

  const turnOff = async () => {
    if (!window.confirm("Turn the inbound webhook off? Anything posting to its address will stop creating work items."))
      return;
    await fetch(base, { method: "DELETE", credentials: "same-origin" });
    setUrl("");
    await state.mutate();
  };

  if (!state.data) return null;
  return (
    <div className="mt-8 flex flex-col gap-2 border-t border-subtle pt-6">
      <h4 className="text-13 font-medium">Create work items from other tools</h4>
      <p className="text-12 text-secondary">
        A secret address that turns any POST with JSON <code>{'{ "title", "description", "priority" }'}</code> into a
        work item, for Zapier, Make, n8n, Sentry or your own forms. Requests land in intake when it is on. Up to 60 an
        hour.
      </p>
      {url && (
        <div className="flex items-center gap-2">
          <code className="truncate rounded-sm bg-layer-1 px-2 py-1 text-12">{url}</code>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void copyTextToClipboard(url).then(() =>
                setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied", message: "It will not be shown again." })
              )
            }
          >
            Copy
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => void create()}>
          {state.data.enabled ? "Replace address" : "Create address"}
        </Button>
        {state.data.enabled && (
          <Button variant="secondary" size="sm" onClick={() => void turnOff()}>
            Turn off
          </Button>
        )}
      </div>
    </div>
  );
}
