/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { route } from "./router";

// Version history: kept by the server (apps/edge workspace-do.ts). Intake items are work items, and
// their history is asked for by the work item's id too.
for (const kind of ["work-items", "issues", "epics", "intake-work-items"]) {
  const VERSIONS = `/api/workspaces/:slug/projects/:projectId/${kind}/:issueId/description-versions`;
  route("GET", VERSIONS, async (_r, context, { slug, issueId }) => {
    const results = await context.api.descriptionVersions(slug!, issueId!);
    return {
      cursor: "",
      next_cursor: null,
      next_page_results: false,
      page_count: results.length,
      prev_cursor: null,
      prev_page_results: false,
      results,
      total_pages: 1,
      total_results: results.length,
    };
  });
  route("GET", `${VERSIONS}/:versionId`, (_r, context, { slug, issueId, versionId }) =>
    context.api.descriptionVersion(slug!, issueId!, versionId!)
  );
}
