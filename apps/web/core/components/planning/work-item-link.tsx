import { Link } from "react-router";
import { CircleCheck, CircleDashed } from "lucide-react";
import type { PlanningWorkItem } from "@/services/planning.service";

/** A linked work item: done or not, its number and its name. */
export function WorkItemLink({ item, workspaceSlug }: { item: PlanningWorkItem; workspaceSlug: string }) {
  const Icon = item.completed ? CircleCheck : CircleDashed;
  return (
    <Link
      to={`/${workspaceSlug}/browse/${item.identifier}/`}
      className="flex min-w-0 items-center gap-2 text-13 text-primary hover:underline"
    >
      <Icon
        aria-hidden="true"
        className={item.completed ? "size-3.5 shrink-0 text-success-primary" : "size-3.5 shrink-0 text-tertiary"}
      />
      <span className="shrink-0 text-secondary">{item.identifier}</span>
      <span className="truncate">{item.name}</span>
    </Link>
  );
}
