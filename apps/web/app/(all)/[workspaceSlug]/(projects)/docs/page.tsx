/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { DocsHome } from "@/components/docs/docs-pages";

export default function WorkspaceDocsPage() {
  const { workspaceSlug } = useParams();
  return (
    <>
      <WorkspacePageHead title="Docs" />
      <DocsHome workspaceSlug={workspaceSlug?.toString() ?? ""} />
    </>
  );
}
