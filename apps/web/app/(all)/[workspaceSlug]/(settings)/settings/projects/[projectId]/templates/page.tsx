/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectTemplates } from "@/components/project/settings/templates";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsPageHeader } from "@/components/settings/page-header";

function TemplatesSettingsPage() {
  const { workspaceSlug, projectId } = useParams();
  return (
    <SettingsContentWrapper
      header={<SettingsPageHeader leftItem={<span className="text-13 font-medium">Templates</span>} />}
      hugging
    >
      <ProjectPageHead projectId={projectId?.toString() ?? ""} titleKey="Templates" />
      <ProjectTemplates workspaceSlug={workspaceSlug?.toString() ?? ""} projectId={projectId?.toString() ?? ""} />
    </SettingsContentWrapper>
  );
}

export default observer(TemplatesSettingsPage);
