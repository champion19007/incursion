/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
// ui
import { Button } from "@plane/propel/button";
import { getCompactAsset } from "@plane/propel/empty-state";

type Props = {
  onClick: () => void;
};

export function WebhooksEmptyState(props: Props) {
  const { onClick } = props;
  return (
    <div
      className={`mx-auto flex w-full items-center justify-center rounded-xs border border-subtle bg-surface-2 px-16 py-10 lg:w-3/4`}
    >
      <div className="flex w-full flex-col items-center text-center">
        {getCompactAsset("webhook")}
        <h6 className="mt-4 mb-2 text-16 font-semibold">No webhooks</h6>
        <p className="mb-7 text-tertiary sm:mb-8">Create webhooks to receive real-time updates and automate actions</p>
        <Button className="flex items-center gap-1.5" onClick={onClick}>
          Add webhook
        </Button>
      </div>
    </div>
  );
}
