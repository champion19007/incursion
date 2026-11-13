/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "react-router";
import { ProjectPageHead } from "@/components/core/page-title";
import { WeeklyTimesheet } from "@/components/time-tracking/weekly-timesheet";

export default function TimesheetsPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.time.title" />
      <WeeklyTimesheet workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
