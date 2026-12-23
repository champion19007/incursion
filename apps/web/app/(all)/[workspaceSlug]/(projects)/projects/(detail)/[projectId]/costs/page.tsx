import { useParams } from "react-router";
import { AppHeader } from "@/components/core/app-header";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectCosts } from "@/components/costs/project-costs";

export default function CostsPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.costs.heading" />
      {/* The page has a heading of its own; phones also need the title bar and the project tabs. */}
      <AppHeader header={null} className="md:hidden" />
      <ProjectCosts key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
