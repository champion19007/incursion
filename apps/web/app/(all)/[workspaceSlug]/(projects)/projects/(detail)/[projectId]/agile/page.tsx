import { useParams } from "react-router";
import { ProjectAgile } from "@/components/agile/project-agile";

export default function AgilePage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return <ProjectAgile key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />;
}
