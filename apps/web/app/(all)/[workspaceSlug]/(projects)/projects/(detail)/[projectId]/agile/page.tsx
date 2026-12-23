import { useParams } from "react-router";
import { AppHeader } from "@/components/core/app-header";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectAgile } from "@/components/agile/project-agile";

export default function AgilePage() {
  const { workspaceSlug, projectId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.workbench.agile_planning" />
      {/* The page has a heading of its own; phones also need the title bar and the project tabs. */}
      <AppHeader header={null} className="md:hidden" />
      <ProjectAgile key={`${workspaceSlug}-${projectId}`} workspaceSlug={workspaceSlug} projectId={projectId} />
    </>
  );
}
