/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import Link from "next/link";
import { useTranslation } from "@incursion/i18n";
import { Button, getButtonStyling } from "@incursion/propel/button";
import { Logo } from "@incursion/propel/emoji-icon-picker";
import { useProject } from "@/hooks/store/use-project";
import { ProjectFeatures } from "@/components/project/settings/features";

type Props = {
  workspaceSlug: string;
  projectId: string | null;
  onClose: () => void;
};

export const ProjectFeatureUpdate = observer(function ProjectFeatureUpdate(props: Props) {
  const { workspaceSlug, projectId, onClose } = props;
  // store hooks
  const { t } = useTranslation();
  const { getProjectById } = useProject();

  if (!workspaceSlug || !projectId) return null;
  const currentProjectDetails = getProjectById(projectId);
  if (!currentProjectDetails) return null;

  return (
    <>
      <div className="vertical-scrollbar scrollbar-sm max-h-[65vh] overflow-y-auto px-6 py-6">
        <h2 className="flex items-center gap-2 text-18 font-semibold text-primary">
          <Logo logo={currentProjectDetails.logo_props} size={20} />
          <span className="break-all">{currentProjectDetails.name}</span>
        </h2>
        <p className="mt-1 text-13 text-secondary">
          Your project is ready. Turn on what it needs now, or change this later in its settings.
        </p>
        <ProjectFeatures workspaceSlug={workspaceSlug} projectId={projectId} />
      </div>
      <div className="flex justify-end gap-2 border-t border-subtle px-6 py-4">
        <Button variant="secondary" size="lg" onClick={onClose}>
          {t("close")}
        </Button>
        <Link
          href={`/${workspaceSlug}/projects/${projectId}/issues`}
          onClick={onClose}
          className={getButtonStyling("primary", "lg")}
        >
          {t("open_project")}
        </Link>
      </div>
    </>
  );
});
