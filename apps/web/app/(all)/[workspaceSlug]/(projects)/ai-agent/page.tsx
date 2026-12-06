// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { useParams } from "next/navigation";
import { AgentPage } from "@/components/ai/agent/agent-page";
import { WorkspacePageHead } from "@/components/core/page-title";

export default function WorkspaceAgentPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Agent" />
      <AgentPage slug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
