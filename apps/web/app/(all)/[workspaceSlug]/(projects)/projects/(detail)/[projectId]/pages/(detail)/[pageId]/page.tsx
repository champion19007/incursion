/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { DocDetailView } from "@/components/pages/doc-detail";
import type { Route } from "./+types/page";

function PageDetailsPage({ params }: Route.ComponentProps) {
  const { workspaceSlug, projectId, pageId } = params;
  return <DocDetailView workspaceSlug={workspaceSlug} projectId={projectId} pageId={pageId} />;
}

export default observer(PageDetailsPage);
