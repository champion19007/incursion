/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { WorkspacePageHead } from "@/components/core/page-title";
import { AgentScreen } from "@/components/agent/agent-screen";

export default function WorkspaceAgentPage() {
  return (
    <>
      <WorkspacePageHead title="Workbench" />
      <AgentScreen />
    </>
  );
}
