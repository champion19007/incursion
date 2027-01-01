import { useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import useSWR from "swr";
import { useTranslation } from "@incursion/i18n";
import { cn } from "@incursion/utils";
import {
  AgileHeading,
  AgilePage,
  EmptyState,
  ListLoading,
  LoadFailed,
  PageTabs,
  Pager,
  ProgressBar,
} from "@/components/agile/primitives";
import { ToolbarSearch } from "@/components/common/labelled-control";
import { portfolioService } from "@/services/portfolio.service";
import type { PortfolioMember, PortfolioProject } from "@/services/portfolio.service";

const CELL = "px-4 py-2.5";
const NUMBER = cn(CELL, "text-right tabular-nums");
const share = (part: number, whole: number) => (whole === 0 ? 0 : (part / whole) * 100);

/** A number that turns red when there is something late. */
const Late = ({ count }: { count: number }) => (
  <span className={count > 0 ? "font-medium text-danger-primary" : "text-tertiary"}>{count}</span>
);

/** Column names over rows; wide tables scroll inside their own border. */
function Table({
  caption,
  columns,
  children,
}: {
  caption: string;
  columns: { label: string; hint?: string; number?: boolean }[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-subtle">
      <table className="w-full min-w-2xl text-left text-13 text-primary">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-layer-1 text-12 text-secondary">
          <tr>
            {columns.map((column) => (
              <th
                key={column.label}
                scope="col"
                title={column.hint}
                className={cn("px-4 py-2 font-medium whitespace-nowrap", column.number && "text-right")}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle border-t border-subtle">{children}</tbody>
      </table>
    </div>
  );
}

function ProjectsTable({ workspaceSlug, projects }: { workspaceSlug: string; projects: PortfolioProject[] }) {
  const { t } = useTranslation();
  return (
    <Table
      caption={t("agile.portfolio.view_projects")}
      columns={[
        { label: t("agile.portfolio.project") },
        { label: t("agile.portfolio.work_done") },
        { label: t("agile.portfolio.overdue"), number: true },
        { label: t("agile.portfolio.open_risks"), hint: t("agile.portfolio.risks_hint"), number: true },
        { label: t("agile.portfolio.goals_achieved"), number: true },
      ]}
    >
      {projects.map((project) => (
        <tr key={project.id} className="hover:bg-layer-transparent-hover">
          {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- it has a text; the rule does not look that deep */}
          <th scope="row" className={cn(CELL, "font-normal")}>
            <Link
              to={`/${workspaceSlug}/projects/${project.id}/issues`}
              className="flex min-w-0 items-baseline gap-2 hover:underline"
            >
              <span className="truncate font-medium">{project.name}</span>
              <span className="text-12 text-tertiary">{project.identifier}</span>
            </Link>
          </th>
          <td className={CELL}>
            {project.work_items === 0 ? (
              <span className="text-tertiary">{t("agile.portfolio.no_work")}</span>
            ) : (
              <span className="flex items-center gap-3">
                <span className="w-32 shrink-0">
                  <ProgressBar
                    label={t("agile.portfolio.completion_label", { name: project.name })}
                    percent={share(project.completed_items, project.work_items)}
                  />
                </span>
                <span className="whitespace-nowrap text-secondary tabular-nums">
                  {t("agile.portfolio.done_of", { done: project.completed_items, total: project.work_items })}
                </span>
              </span>
            )}
          </td>
          <td className={NUMBER}>
            <Late count={project.overdue_items} />
          </td>
          <td className={NUMBER}>
            <Late count={project.open_risks} />
          </td>
          <td className={NUMBER}>
            <Link to={`/${workspaceSlug}/projects/${project.id}/planning`} className="hover:underline">
              {project.goal_count === 0
                ? t("agile.portfolio.no_goals")
                : t("agile.portfolio.done_of", { done: project.achieved_goals, total: project.goal_count })}
            </Link>
          </td>
        </tr>
      ))}
    </Table>
  );
}

function PeopleTable({ workspaceSlug, people }: { workspaceSlug: string; people: PortfolioMember[] }) {
  const { t } = useTranslation();
  const most = Math.max(...people.map((person) => person.open_items));
  return (
    <Table
      caption={t("agile.portfolio.assignments_caption")}
      columns={[
        { label: t("agile.portfolio.assigned_member") },
        { label: t("agile.portfolio.open_items") },
        { label: t("agile.portfolio.overdue"), number: true },
        { label: t("agile.portfolio.projects"), number: true },
      ]}
    >
      {people.map((person) => (
        <tr key={person.member_id} className="hover:bg-layer-transparent-hover">
          <th scope="row" className={cn(CELL, "font-medium")}>
            <Link to={`/${workspaceSlug}/profile/${person.member_id}`} className="hover:underline">
              {person.member_name || t("agile.portfolio.former_member")}
            </Link>
          </th>
          {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- it has a text; the rule does not look that deep */}
          <td className={CELL}>
            <span className="flex items-center gap-3">
              <span className="w-32 shrink-0">
                <ProgressBar
                  label={t("agile.portfolio.load_label", { name: person.member_name })}
                  percent={share(person.open_items, most)}
                />
              </span>
              <span className="tabular-nums">{person.open_items}</span>
            </span>
          </td>
          <td className={NUMBER}>
            <Late count={person.overdue_items} />
          </td>
          <td className={NUMBER}>{person.project_count}</td>
        </tr>
      ))}
    </Table>
  );
}

/** Workspace > Portfolio: how far every project is, and who has how much open work. */
export const WorkspacePortfolio = observer(function WorkspacePortfolio({ workspaceSlug }: { workspaceSlug: string }) {
  const { t } = useTranslation();
  const [view, setView] = useState<"projects" | "workload">("projects");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const projects = useSWR(
    view === "projects" ? ["portfolio-projects", workspaceSlug, page, search] : null,
    () => portfolioService.projects(workspaceSlug, page, search),
    { keepPreviousData: true }
  );
  const workload = useSWR(
    view === "workload" ? ["portfolio-workload", workspaceSlug, page, search] : null,
    () => portfolioService.workload(workspaceSlug, page, search),
    { keepPreviousData: true }
  );
  const active = view === "projects" ? projects : workload;
  const noMatch = view === "projects" ? "agile.portfolio.no_matching_projects" : "agile.portfolio.no_matching_members";

  return (
    <AgilePage>
      <AgileHeading title={t("agile.portfolio.title")} description={t("agile.portfolio.intro")} />
      <PageTabs
        label={t("agile.portfolio.views")}
        tabs={[
          { key: "projects", label: t("agile.portfolio.view_projects") },
          { key: "workload", label: t("agile.portfolio.view_assignments") },
        ]}
        value={view}
        onChange={(next) => {
          setView(next);
          setPage(1);
          setSearch("");
        }}
      />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <ToolbarSearch
          value={search}
          onChange={(text) => {
            setSearch(text);
            setPage(1);
          }}
          placeholder={view === "projects" ? t("agile.portfolio.find_projects") : t("agile.portfolio.find_members")}
        />
        {view === "workload" && <p className="text-12 text-secondary">{t("agile.portfolio.assignments_note")}</p>}
      </div>
      {!active.data && active.isLoading && <ListLoading />}
      {active.error && !active.data && (
        <LoadFailed message={t("agile.portfolio.failed")} onRetry={() => void active.mutate()} />
      )}
      {active.data?.count === 0 && (
        <EmptyState
          title={
            search
              ? t(noMatch)
              : t(view === "projects" ? "agile.portfolio.no_projects_title" : "agile.portfolio.no_assignments_title")
          }
        >
          {search
            ? t("agile.portfolio.try_other_words")
            : t(view === "projects" ? "agile.portfolio.no_projects" : "agile.portfolio.no_assignments")}
        </EmptyState>
      )}
      {view === "projects" && !!projects.data?.count && (
        <ProjectsTable workspaceSlug={workspaceSlug} projects={projects.data.results} />
      )}
      {view === "workload" && !!workload.data?.count && (
        <PeopleTable workspaceSlug={workspaceSlug} people={workload.data.results} />
      )}
      {active.data && <Pager page={page} next={active.data.next_page} onPage={setPage} />}
    </AgilePage>
  );
});
