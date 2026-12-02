/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectRecurringItems } from "@/components/project/settings/recurring-items";
import { ProjectTemplates } from "@/components/project/settings/templates";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsPageHeader } from "@/components/settings/page-header";

function TemplatesSettingsPage() {
  const { workspaceSlug, projectId } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pid = projectId?.toString() ?? "";
  return (
    <SettingsContentWrapper
      header={<SettingsPageHeader leftItem={<span className="text-13 font-medium">Templates & Recurring</span>} />}
      hugging
    >
      <ProjectPageHead projectId={pid} titleKey="Templates & Recurring" />
      <ProjectTemplates workspaceSlug={slug} projectId={pid} />
      <div className="my-8 border-t border-subtle pt-8">
        <ProjectRecurringItems workspaceSlug={slug} projectId={pid} />
      </div>
    </SettingsContentWrapper>
  );
}

export default observer(TemplatesSettingsPage);
