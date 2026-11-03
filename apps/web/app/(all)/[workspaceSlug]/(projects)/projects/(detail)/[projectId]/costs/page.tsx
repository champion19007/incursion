import { useParams } from "react-router";
import { ProjectCosts } from "@/components/costs/project-costs";

export default function CostsPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return <ProjectCosts key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />;
}
