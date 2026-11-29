/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { InitiativesPage } from "@/components/initiatives/initiatives-page";

export default function WorkspaceInitiativesPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Initiatives" />
      <InitiativesPage workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
