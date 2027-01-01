/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import Link from "next/link";
import { useParams } from "next/navigation";
import type { IWebhook } from "@incursion/types";
import { ToggleSwitch } from "@incursion/ui";
// hooks
import { useWebhook } from "@/hooks/store/use-webhook";
import { WebhookFailure } from "./webhook-failure";

interface IWebhookListItem {
  webhook: IWebhook;
}

export function WebhooksListItem(props: IWebhookListItem) {
  const { webhook } = props;
  // router
  const { workspaceSlug } = useParams();
  // store hooks
  const { updateWebhook } = useWebhook();

  const handleToggle = async () => {
    if (!workspaceSlug || !webhook.id) return;
    await updateWebhook(workspaceSlug.toString(), webhook.id, { is_active: !webhook.is_active });
  };

  return (
    <div className="space-y-2 px-4 py-3.5">
      <div className="flex items-center justify-between gap-4">
        <Link
          href={`/${workspaceSlug}/settings/webhooks/${webhook?.id}`}
          className="min-w-0 flex-1 truncate text-13 font-medium text-primary hover:underline"
        >
          {webhook.url}
        </Link>
        <span className="text-12 text-tertiary">{webhook.is_active ? "On" : "Off"}</span>
        <ToggleSwitch label={`Send events to ${webhook.url}`} value={webhook.is_active} onChange={handleToggle} />
      </div>
      <WebhookFailure webhook={webhook} />
    </div>
  );
}
