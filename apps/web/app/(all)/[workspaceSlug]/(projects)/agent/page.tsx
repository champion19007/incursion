/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { WorkspacePageHead } from "@/components/core/page-title";
import { AgentComposer } from "@/components/agent/agent-composer";

// The agent itself is Incursion Pro, a separate service; this page is only the screen that talks to it.
export default function WorkspaceAgentPage() {
  return (
    <>
      <WorkspacePageHead title="AI agent" />
      <AgentComposer />
    </>
  );
}
