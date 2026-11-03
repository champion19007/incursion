import { useParams } from "react-router";
import { ProjectPlanning } from "@/components/planning/project-planning";

export default function PlanningPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return <ProjectPlanning key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />;
}
