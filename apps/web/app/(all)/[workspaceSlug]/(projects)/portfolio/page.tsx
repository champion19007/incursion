import { useParams } from "react-router";
import { useTranslation } from "@incursion/i18n";
import { WorkspacePageHead } from "@/components/core/page-title";
import { WorkspacePortfolio } from "@/components/portfolio/workspace-portfolio";

export default function PortfolioPage() {
  const { workspaceSlug } = useParams();
  const { t } = useTranslation();
  if (!workspaceSlug) return null;
  return (
    <>
      <WorkspacePageHead title={t("agile.portfolio.title")} />
      <WorkspacePortfolio key={workspaceSlug} workspaceSlug={workspaceSlug} />
    </>
  );
}
