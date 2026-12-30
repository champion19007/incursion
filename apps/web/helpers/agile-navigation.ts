export const agileViews = [
  { id: "backlog", name: "Backlog", i18nKey: "agile.workbench.view_backlog" },
  { id: "board", name: "Kanban", i18nKey: "agile.workbench.view_kanban" },
  { id: "sprints", name: "Sprints", i18nKey: "agile.workbench.sprints" },
  { id: "epics", name: "Epics", i18nKey: "agile.workbench.view_epics" },
  { id: "status", name: "Status", i18nKey: "agile.workbench.view_status" },
  { id: "reports", name: "Reports", i18nKey: "agile.workbench.view_reports" },
  { id: "activity", name: "Timeline", i18nKey: "agile.workbench.view_timeline" },
  { id: "team", name: "Team", i18nKey: "agile.workbench.view_team" },
  { id: "wiki", name: "Wiki", i18nKey: "agile.workbench.view_wiki" },
  { id: "archive", name: "Archive", i18nKey: "agile.workbench.view_archive" },
  { id: "settings", name: "Agile settings", i18nKey: "agile.workbench.view_settings" },
] as const;

export type AgileView = (typeof agileViews)[number]["id"];

/** A view's label: its translation, or its English name where no translation exists yet. */
export const agileViewLabel = (view: (typeof agileViews)[number], t: (key: string) => string) => {
  const text = t(view.i18nKey);
  return text && text !== view.i18nKey ? text : view.name;
};

/** The planning view named in the address, or the backlog. */
export function getAgileView(params: URLSearchParams): AgileView {
  if (params.has("wiki")) return "wiki";
  return agileViews.find((view) => view.id === params.get("view"))?.id ?? "backlog";
}

/** The address's query with another planning view chosen. */
export function agileViewParams(params: URLSearchParams, view: AgileView): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set("view", view);
  if (view !== "wiki") next.delete("wiki");
  return next;
}
