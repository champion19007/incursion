import { useParams } from "react-router";
import { useTranslation } from "@plane/i18n";
import { PageHead } from "@/components/core/page-title";
import { WorkspacePortfolio } from "@/components/portfolio/workspace-portfolio";

export default function PortfolioPage() {
  const { workspaceSlug } = useParams();
  const { t } = useTranslation();
  if (!workspaceSlug) return null;
  return (
    <>
      <PageHead title={t("agile.portfolio.title")} />
      <WorkspacePortfolio key={workspaceSlug} workspaceSlug={workspaceSlug} />
    </>
  );
}
