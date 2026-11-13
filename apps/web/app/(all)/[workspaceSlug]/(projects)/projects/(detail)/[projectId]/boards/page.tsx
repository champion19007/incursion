import { useParams } from "react-router";
import { ProjectPageHead } from "@/components/core/page-title";
import { ProjectBoards } from "@/components/boards/project-boards";

export default function BoardsPage() {
  const { workspaceSlug, projectId, boardId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <>
      <ProjectPageHead projectId={projectId} titleKey="agile.boards.heading" />
      <ProjectBoards
        key={`${workspaceSlug}-${projectId}-${boardId ?? "list"}`}
        workspaceSlug={workspaceSlug}
        projectId={projectId}
        boardId={boardId}
      />
    </>
  );
}
