/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { PageIntro } from "@/components/common/page-intro";
import { ProjectPageRoot } from "@/components/projects/page";

function ProjectsPage() {
  return (
    <div className="flex size-full flex-col overflow-hidden">
      <PageIntro
        title="Archives"
        description="Projects you put away. Their work is kept; restore one to use it again."
      />
      <div className="min-h-0 flex-1">
        <ProjectPageRoot />
      </div>
    </div>
  );
}

export default ProjectsPage;
