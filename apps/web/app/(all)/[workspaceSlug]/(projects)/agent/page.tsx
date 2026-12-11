/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Bot } from "lucide-react";
import { WorkspacePageHead } from "@/components/core/page-title";

// The AI agent is an Incursion Pro feature and runs as a separate service, not in this open-source app.
export default function WorkspaceAgentPage() {
  return (
    <>
      <WorkspacePageHead title="AI agent" />
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <Bot className="size-10 text-placeholder" />
        <h1 className="text-18 font-semibold text-primary">AI agent</h1>
        <p className="max-w-md text-13 text-tertiary">
          The AI agent is part of Incursion Pro, which runs as a separate service. It is not connected to this
          workspace.
        </p>
      </div>
    </>
  );
}
