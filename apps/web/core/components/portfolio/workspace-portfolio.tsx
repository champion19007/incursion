import { useTranslation } from "@plane/i18n";
import { useState } from "react";
import { observer } from "mobx-react";
import { Link } from "react-router";
import useSWR from "swr";
import { portfolioService } from "@/services/portfolio.service";
import { formatDuration } from "@/components/time-tracking/helpers";
import { planningButton, planningInput, planningTab } from "@/components/planning/styles";
import { AppSidebarToggleButton } from "@/components/sidebar/sidebar-toggle-button";
import { useAppTheme } from "@/hooks/store/use-app-theme";

export const WorkspacePortfolio = observer(function WorkspacePortfolio({ workspaceSlug }: { workspaceSlug: string }) {
  const { t } = useTranslation();
  const { sidebarCollapsed } = useAppTheme();
  const [view, setView] = useState<"projects" | "workload">("projects");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const projects = useSWR(view === "projects" ? ["portfolio-projects", workspaceSlug, page, search] : null, () =>
    portfolioService.projects(workspaceSlug, page, search)
  );
  const workload = useSWR(view === "workload" ? ["portfolio-workload", workspaceSlug, page, search] : null, () =>
    portfolioService.workload(workspaceSlug, page, search)
  );
  const active = view === "projects" ? projects : workload;
  return (
    <div className="flex size-full min-h-0 min-w-0 flex-col">
      <header className="flex h-header shrink-0 items-center gap-3 border-b border-subtle bg-surface-1 px-4">
        {sidebarCollapsed && (
          <div className="shrink-0 [&>button]:size-11 md:[&>button]:size-6">
            <AppSidebarToggleButton />
          </div>
        )}
        <nav aria-label={t("agile.portfolio.breadcrumb")} className="text-sm flex min-w-0 items-center gap-2">
          <Link to={`/${workspaceSlug}/projects/`} className="text-secondary hover:text-primary">
            {t("agile.portfolio.projects")}
          </Link>
          <span aria-hidden="true" className="text-tertiary">
            /
          </span>
          <span className="font-medium text-primary">{t("agile.portfolio.title")}</span>
        </nav>
      </header>
      <section
        aria-label={t("agile.portfolio.page_label")}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8"
      >
        <div className="mx-auto max-w-6xl space-y-5">
          <header>
            <h1 className="text-xl font-semibold text-primary">{t("agile.portfolio.title")}</h1>
            <p className="text-sm mt-1 text-secondary">{t("agile.portfolio.intro")}</p>
          </header>
          <nav aria-label={t("agile.portfolio.views")} className="flex gap-6 border-b border-subtle">
            {(["projects", "workload"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                className={planningTab}
                onClick={() => {
                  setView(value);
                  setPage(1);
                  setSearch("");
                }}
              >
                {value === "projects" ? t("agile.portfolio.view_projects") : t("agile.portfolio.view_assignments")}
              </button>
            ))}
          </nav>
          <label className="text-sm block max-w-md space-y-1 text-primary">
            {view === "projects" ? t("agile.portfolio.find_projects") : t("agile.portfolio.find_members")}
            <input
              type="search"
              value={search}
              maxLength={255}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className={planningInput}
            />
          </label>
          <p className="text-sm text-secondary">
            Archived projects and draft/archived/triage work items are excluded. Your project membership must be active.{" "}
            {view === "workload" ? t("agile.portfolio.assignments_note") : t("agile.portfolio.projects_note")}
          </p>
          {active.isLoading && (
            <p role="status" className="text-sm text-secondary">
              {t("agile.portfolio.loading")}
            </p>
          )}
          {active.error ? (
            <div role="alert" className="text-sm space-y-2 text-primary">
              <p>{t("agile.portfolio.failed")}</p>
              <button type="button" className={planningButton} onClick={() => void active.mutate()}>
                {t("agile.portfolio.retry")}
              </button>
            </div>
          ) : (
            <>
              {active.data && (
                <p className="text-sm text-secondary">
                  Overdue means an unfinished work item due before {active.data.today}, using your device timezone.
                </p>
              )}
              {view === "projects" && projects.data && (
                <>
                  {projects.data.count === 0 && (
                    <p className="text-sm text-secondary">
                      {search ? t("agile.portfolio.no_matching_projects") : t("agile.portfolio.no_projects")}
                    </p>
                  )}
                  <div className="space-y-4">
                    {projects.data.results.map((project) => (
                      <article
                        key={project.id}
                        aria-label={t("agile.portfolio.project_named", { name: project.name })}
                        className="min-w-0 space-y-4 rounded border border-strong p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="font-semibold break-words text-primary">
                              <Link
                                to={`/${workspaceSlug}/projects/${project.id}/issues`}
                                className="text-accent-primary underline underline-offset-2"
                              >
                                {project.name}
                              </Link>
                            </h2>
                            <p className="text-sm text-secondary">{project.identifier}</p>
                          </div>
                          <p className="text-sm font-medium text-primary">{project.overdue_items} overdue</p>
                        </div>
                        <div className="space-y-2">
                          <p className="text-sm text-primary">
                            {t("agile.portfolio.completion", {
                              done: project.completed_items,
                              total: project.work_items,
                            })}
                          </p>
                          {project.work_items > 0 && (
                            <progress
                              aria-label={t("agile.portfolio.completion_label", { name: project.name })}
                              value={project.completed_items}
                              max={project.work_items}
                              className="accent-accent-primary h-2 w-full"
                            />
                          )}
                        </div>
                        <dl className="text-sm grid gap-3 sm:grid-cols-3">
                          <div>
                            <dt className="text-secondary">{t("agile.portfolio.goals_achieved")}</dt>
                            <dd className="font-medium text-primary">
                              {project.achieved_goals} of {project.goal_count}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-secondary">{t("agile.portfolio.open_risks")}</dt>
                            <dd className="font-medium text-primary">{project.open_risks}</dd>
                          </div>
                          <div>
                            <dt className="text-secondary">
                              {project.time_scope === "project"
                                ? t("agile.portfolio.project_time")
                                : t("agile.portfolio.your_time")}
                            </dt>
                            <dd className="font-medium text-primary">{formatDuration(project.time_minutes)}</dd>
                          </div>
                        </dl>
                        <div className="text-sm flex flex-wrap gap-3">
                          <Link
                            to={`/${workspaceSlug}/projects/${project.id}/planning`}
                            className="text-accent-primary underline underline-offset-2"
                          >
                            {t("agile.portfolio.goals_ideas")}
                          </Link>
                          <Link
                            to={`/${workspaceSlug}/projects/${project.id}/boards`}
                            className="text-accent-primary underline underline-offset-2"
                          >
                            {t("agile.portfolio.boards")}
                          </Link>
                          <Link
                            to={`/${workspaceSlug}/projects/${project.id}/timesheets`}
                            className="text-accent-primary underline underline-offset-2"
                          >
                            {t("agile.portfolio.time_tracking")}
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
              {view === "workload" && workload.data && (
                <>
                  {workload.data.count === 0 && (
                    <p className="text-sm text-secondary">
                      {search ? t("agile.portfolio.no_matching_members") : t("agile.portfolio.no_assignments")}
                    </p>
                  )}
                  <div className="overflow-x-auto rounded border border-strong">
                    <table className="text-sm min-w-full text-left text-primary">
                      <caption className="sr-only">{t("agile.portfolio.assignments_caption")}</caption>
                      <thead>
                        <tr className="border-b border-strong">
                          <th scope="col" className="p-3">
                            {t("agile.portfolio.assigned_member")}
                          </th>
                          <th scope="col" className="p-3">
                            {t("agile.portfolio.open_items")}
                          </th>
                          <th scope="col" className="p-3">
                            {t("agile.portfolio.overdue")}
                          </th>
                          <th scope="col" className="p-3">
                            {t("agile.portfolio.projects")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {workload.data.results.map((member) => (
                          <tr key={member.member_id} className="border-b border-subtle">
                            <th scope="row" className="min-w-40 p-3 font-medium break-words">
                              {member.member_name || member.member_id}
                            </th>
                            <td className="p-3">{member.open_items}</td>
                            <td className="p-3">{member.overdue_items}</td>
                            <td className="p-3">{member.project_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {active.data && active.data.count > 0 && (
                <footer className="text-sm flex flex-wrap items-center justify-between gap-3 text-secondary">
                  <p>
                    Page {page} · {active.data.count} total
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={planningButton}
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      {t("agile.portfolio.previous_page")}
                    </button>
                    <button
                      type="button"
                      className={planningButton}
                      disabled={!active.data.next_page}
                      onClick={() => setPage(page + 1)}
                    >
                      {t("agile.portfolio.next_page")}
                    </button>
                  </div>
                </footer>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
});
