/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";

const api = (slug: string, part: string) => `/api/workspaces/${encodeURIComponent(slug)}/${part}`;
const send = (url: string, method: string, body?: unknown) =>
  fetch(url, {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
const refused = () => setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: "Please try again." });
const copy = (text: string) =>
  void navigator.clipboard.writeText(text).then(() => setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied" }));

/** Workspace settings > Security: SCIM 2.0, so a directory adds and removes people automatically. */
export function ScimProvisioning({ workspaceSlug }: { workspaceSlug: string }) {
  const saved = useSWR(["workspace-scim", workspaceSlug], async () => {
    const response = await fetch(api(workspaceSlug, "scim"), { credentials: "same-origin" });
    return ((await response.json()) as { enabled?: boolean }).enabled === true;
  });
  const [shown, setShown] = useState<{ url: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (saved.data && !window.confirm("Make a new token? The directory stops working until it has the new one."))
      return;
    setBusy(true);
    try {
      const response = await send(api(workspaceSlug, "scim"), "POST");
      if (!response.ok) return refused();
      setShown((await response.json()) as { url: string; token: string });
      await saved.mutate(true, { revalidate: false });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Turn SCIM off? Your directory will no longer add or remove people here.")) return;
    setBusy(true);
    try {
      await send(api(workspaceSlug, "scim"), "DELETE");
      setShown(null);
      await saved.mutate(false, { revalidate: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-body-sm-medium text-primary">User provisioning (SCIM 2.0)</h4>
        <p className="text-caption-md-regular text-secondary">
          Your directory adds people to this workspace when they are assigned the app, and removes them, ending every
          session, when they are unassigned or leave. {saved.data ? "SCIM is on." : "SCIM is off."}
        </p>
      </div>
      {shown && (
        <div className="flex max-w-xl flex-col gap-2 rounded-md border border-subtle p-3 text-13">
          <p className="text-secondary">Copy the token now. It is not shown again.</p>
          {(
            [
              ["SCIM base URL", shown.url],
              ["Bearer token", shown.token],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-secondary">{label}</span>
              <code className="truncate rounded-sm bg-layer-2 px-2 py-0.5">{value}</code>
              <button type="button" className="text-12 text-accent-primary" onClick={() => copy(value)}>
                Copy
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void create()}>
          {saved.data ? "Make a new token" : "Turn on SCIM"}
        </Button>
        {saved.data && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void remove()}>
            Turn off
          </Button>
        )}
      </div>
    </div>
  );
}
