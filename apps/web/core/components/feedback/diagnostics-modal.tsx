/**
 * Copyright (c) 2026-present Incursion contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { Button } from "@incursion/propel/button";
import { setToast, TOAST_TYPE } from "@incursion/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";
import { copyTextToClipboard } from "@incursion/utils";

type Props = { isOpen: boolean; onClose: () => void };

/** Instance admins: versions, which settings exist (never their values) and recent errors, redacted,
 * ready to paste into a bug report (GET /api/admin/diagnostics). */
export function DiagnosticsModal(props: Props) {
  const { isOpen, onClose } = props;
  const [report, setReport] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    // oxlint-disable-next-line react/set-state-in-effect -- clears the last result each time the dialog opens
    setReport(null);
    fetch("/api/admin/diagnostics", { credentials: "same-origin" })
      .then(async (response) =>
        response.ok ? JSON.stringify(await response.json(), null, 2) : `Could not load (${response.status}).`
      )
      .then(setReport)
      .catch(() => setReport("Could not load: no connection to the server."));
  }, [isOpen]);

  const copy = async () => {
    if (!report) return;
    await copyTextToClipboard(report);
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied", message: "Paste it into your bug report." });
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.XXXL}>
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-16 font-medium">Diagnostics</h3>
            <p className="text-13 text-secondary">
              Paste this into a bug report. It shows which settings are present, never their values, and recent errors
              with emails, IDs and tokens taken out.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void copy()} disabled={!report}>
            Copy
          </Button>
        </div>
        <pre className="max-h-[60vh] overflow-auto rounded-sm border border-subtle bg-layer-1 p-3 text-11 whitespace-pre-wrap">
          {report ?? "Loading…"}
        </pre>
      </div>
    </ModalCore>
  );
}
