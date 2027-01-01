/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { TriangleAlert } from "lucide-react";
import type { IWebhook } from "@incursion/types";

/** Why the last delivery failed, and what happens to it. Nothing when deliveries arrive. */
export function WebhookFailure({ webhook }: { webhook: IWebhook }) {
  if (!webhook.last_error || !webhook.last_error_at) return null;
  const waiting = webhook.waiting ?? 0;
  return (
    <p className="flex items-start gap-2 text-12 leading-5 text-secondary">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-primary" aria-hidden />
      <span>
        <span className="font-medium text-primary">The last delivery failed.</span> {webhook.last_error}{" "}
        {new Date(webhook.last_error_at).toLocaleString()}.{" "}
        {waiting > 0
          ? `${waiting} ${waiting === 1 ? "event is" : "events are"} waiting to be sent again.`
          : "It was tried six times and is not sent again. New events still are."}
      </span>
    </p>
  );
}
