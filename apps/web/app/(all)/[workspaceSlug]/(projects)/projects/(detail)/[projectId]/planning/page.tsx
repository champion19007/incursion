import { useParams } from "react-router";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectPlanning } from "@/components/planning/project-planning";

export default function PlanningPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.planning.heading" />
      <ProjectPlanning key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
