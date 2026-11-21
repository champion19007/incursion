export const agileViews = [
  { id: "backlog", name: "Backlog", i18nKey: "agile.workbench.view_backlog" },
  { id: "board", name: "Kanban", i18nKey: "agile.workbench.view_kanban" },
  { id: "sprints", name: "Sprints", i18nKey: "agile.workbench.sprints" },
  { id: "reports", name: "Reports", i18nKey: "agile.workbench.view_reports" },
  { id: "activity", name: "Timeline", i18nKey: "agile.workbench.view_timeline" },
  { id: "wiki", name: "Wiki", i18nKey: "agile.workbench.view_wiki" },
  { id: "archive", name: "Archive", i18nKey: "agile.workbench.view_archive" },
  { id: "settings", name: "Agile settings", i18nKey: "agile.workbench.view_settings" },
] as const;

export type AgileView = (typeof agileViews)[number]["id"];

export function getAgileView(params: URLSearchParams): AgileView {
  if (params.has("wiki")) return "wiki";
  return agileViews.find((view) => view.id === params.get("view"))?.id ?? "backlog";
}

export function agileViewParams(params: URLSearchParams, view: AgileView): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set("view", view);
  if (view !== "wiki") next.delete("wiki");
  return next;
}
