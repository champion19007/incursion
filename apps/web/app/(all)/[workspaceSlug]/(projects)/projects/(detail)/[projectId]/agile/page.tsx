import { useParams } from "react-router";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectAgile } from "@/components/agile/project-agile";

export default function AgilePage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.workbench.agile_planning" />
      <ProjectAgile key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
