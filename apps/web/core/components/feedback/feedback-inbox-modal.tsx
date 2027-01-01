/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";

type TFeedback = {
  id: string;
  email: string;
  kind: string;
  message: string;
  page: string;
  workspace_slug: string;
  created_at: number;
};

type Props = { isOpen: boolean; onClose: () => void };

/** Instance admins: everything people sent with Help > Send feedback, newest first. */
export function FeedbackInboxModal(props: Props) {
  const { isOpen, onClose } = props;
  const [feedback, setFeedback] = useState<TFeedback[] | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    // oxlint-disable-next-line react/set-state-in-effect -- clears the last result each time the dialog opens
    setFeedback(null);
    fetch("/api/admin/feedback", { credentials: "same-origin" })
      .then(async (response) => (response.ok ? ((await response.json()) as { feedback: TFeedback[] }).feedback : []))
      .then(setFeedback)
      .catch(() => setFeedback([]));
  }, [isOpen]);

  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.XXXL}>
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-16 font-medium">Feedback from users</h3>
          <a href="/api/admin/feedback?format=csv" className="text-13 text-accent-primary hover:underline">
            Download CSV
          </a>
        </div>
        {feedback === null ? (
          <p className="text-13 text-secondary">Loading…</p>
        ) : feedback.length === 0 ? (
          <p className="text-13 text-secondary">Nothing yet.</p>
        ) : (
          <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {feedback.map((item) => (
              <li key={item.id} className="rounded-sm border border-subtle p-3 text-13">
                <div className="flex flex-wrap gap-x-3 text-11 text-secondary">
                  <span className="font-medium capitalize">{item.kind}</span>
                  <a href={`mailto:${item.email}`} className="hover:underline">
                    {item.email}
                  </a>
                  {item.workspace_slug && <span>{item.workspace_slug}</span>}
                  {item.page && <span className="truncate">{item.page}</span>}
                  <span>{new Date(item.created_at * 1000).toLocaleString()}</span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap">{item.message}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalCore>
  );
}
