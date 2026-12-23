import { useParams } from "react-router";
import { AppHeader } from "@/components/core/app-header";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectPlanning } from "@/components/planning/project-planning";

export default function PlanningPage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.planning.heading" />
      {/* The page has a heading of its own; phones also need the title bar and the project tabs. */}
      <AppHeader header={null} className="md:hidden" />
      <ProjectPlanning key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
