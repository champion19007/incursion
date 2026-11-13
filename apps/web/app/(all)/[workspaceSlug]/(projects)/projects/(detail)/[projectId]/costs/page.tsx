import { useParams } from "react-router";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectCosts } from "@/components/costs/project-costs";

export default function CostsPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.costs.heading" />
      <ProjectCosts key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
