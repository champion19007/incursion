export const agileViews = [
  { id: "backlog", name: "Backlog" },
  { id: "board", name: "Kanban" },
  { id: "sprints", name: "Sprints" },
  { id: "reports", name: "Reports" },
  { id: "activity", name: "Activity" },
  { id: "wiki", name: "Wiki" },
  { id: "archive", name: "Archive" },
  { id: "settings", name: "Settings" },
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
