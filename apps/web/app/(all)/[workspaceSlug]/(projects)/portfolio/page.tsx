import { useParams } from "react-router";
import { WorkspacePortfolio } from "@/components/portfolio/workspace-portfolio";

export default function PortfolioPage() {
  const { workspaceSlug } = useParams();
  if (!workspaceSlug) return null;
  return <WorkspacePortfolio key={workspaceSlug} workspaceSlug={workspaceSlug} />;
}
