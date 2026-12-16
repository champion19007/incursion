/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { WorkspacePageHead } from "@/components/core/page-title";
import { DocsCollection } from "@/components/docs/docs-pages";
import { useProject } from "@/hooks/store/use-project";

export default observer(function WorkspaceDocsCollectionPage() {
  const { workspaceSlug, collectionId } = useParams();
  const { getProjectById } = useProject();
  const id = collectionId?.toString() ?? "";
  return (
    <>
      <WorkspacePageHead title={getProjectById(id)?.name ?? "Collection"} />
      <DocsCollection workspaceSlug={workspaceSlug?.toString() ?? ""} projectId={id} />
    </>
  );
});
