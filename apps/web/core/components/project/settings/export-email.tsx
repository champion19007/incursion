/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";

type Props = { workspaceSlug: string; projectId: string };

const REFUSALS: Record<string, string> = {
  export_too_soon: "An export was made in the last ten minutes. Please wait a little.",
  storage_full: "Storage is nearly full, so the export could not be kept. Please tell your administrator.",
  email_not_sent: "The export was made but the email could not be sent. Please try again later.",
  too_many_requests: "Today's email limit is reached. Please try again tomorrow.",
};

/** Project settings > General (admins): every row of the project, emailed as a link that works 7 days. */
export function ProjectExportEmail({ workspaceSlug, projectId }: Props) {
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceSlug)}/projects/${encodeURIComponent(projectId)}/export`,
        { method: "POST", credentials: "same-origin" }
      );
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        setToast({ type: TOAST_TYPE.SUCCESS, title: "Export on its way", message: "Check your email for the link." });
      } else {
        const message = REFUSALS[body.error ?? ""] ?? "Please try again.";
        setToast({ type: TOAST_TYPE.ERROR, title: "No export", message });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-8 flex flex-col gap-1 border-t border-subtle pt-6">
      <h4 className="text-13 font-medium">Full export</h4>
      <p className="text-12 text-secondary">
        Everything in this project (work items, comments, pages, cycles and history) as one file. We email you a
        download link that works for 7 days. Uploaded files are listed, not included.
      </p>
      <div className="mt-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void send()}>
          Email me a full export
        </Button>
      </div>
    </div>
  );
}
