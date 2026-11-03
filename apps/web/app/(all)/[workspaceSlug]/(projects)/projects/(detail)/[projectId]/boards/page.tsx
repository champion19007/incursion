import { useParams } from "react-router";
import { ProjectBoards } from "@/components/boards/project-boards";

export default function BoardsPage() {
  const { workspaceSlug, projectId, boardId } = useParams();
  if (!workspaceSlug || !projectId) return null;
  return (
    <ProjectBoards
      key={`${workspaceSlug}-${projectId}-${boardId ?? "list"}`}
      workspaceSlug={workspaceSlug}
      projectId={projectId}
      boardId={boardId}
    />
  );
}
