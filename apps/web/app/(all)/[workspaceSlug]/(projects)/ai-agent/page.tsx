// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { observer } from "mobx-react";
import { AiAgentWorkspace } from "@/components/ai/ai-agent-workspace";
import { WorkspacePageHead } from "@/components/core/page-title";

function WorkspaceAiAgentPage() {
  return (
    <>
      <WorkspacePageHead title="Agent" />
      <AiAgentWorkspace />
    </>
  );
}

export default observer(WorkspaceAiAgentPage);
