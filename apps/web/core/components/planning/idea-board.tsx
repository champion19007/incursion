import { useState } from "react";
import { Target } from "lucide-react";
import { useTranslation } from "@incursion/i18n";
import { Button } from "@incursion/propel/button";
import { CustomMenu } from "@incursion/ui";
import { cn } from "@incursion/utils";
import type { IdeaStatus, ProjectIdea } from "@/services/planning.service";
import { IDEA_STATUSES } from "./styles";
import { WorkItemLink } from "./work-item-link";

type Props = {
  workspaceSlug: string;
  ideas: ProjectIdea[];
  goalTitle: (goalId: string) => string | undefined;
  /** The idea that is being made into a work item now. */
  converting: string | null;
  onEdit: (idea: ProjectIdea) => void;
  onDelete: (idea: ProjectIdea) => void;
  onMove: (idea: ProjectIdea, status: IdeaStatus) => void;
  onConvert: (idea: ProjectIdea) => void;
};

/** Ideas in a column per status. Dragging a card, or its menu, moves it. */
export function IdeaBoard({ workspaceSlug, ideas, goalTitle, converting, onEdit, onDelete, onMove, onConvert }: Props) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState<ProjectIdea | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const statuses = IDEA_STATUSES;

  return (
    <section
      aria-label={t("agile.planning.idea_board")}
      className="grid auto-cols-[minmax(17rem,1fr)] grid-flow-col items-start gap-3 overflow-x-auto pb-4"
    >
      {statuses.map((status) => {
        const label = t(`agile.planning.idea_status.${status}`);
        const items = ideas.filter((idea) => idea.status === status);
        return (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a drop target; the card's menu moves it too
          <section
            key={status}
            aria-label={t("agile.planning.status_ideas", { status: label })}
            onDragOver={(event) => {
              if (!dragging) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setOver(status);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setOver(null);
              setDragging(null);
              if (dragging && dragging.status !== status) onMove(dragging, status);
            }}
            className={cn(
              "flex min-h-40 flex-col gap-2 rounded-lg bg-layer-1 p-2",
              over === status && "outline-2 outline-accent-strong"
            )}
          >
            <h2 className="flex items-center gap-2 px-1 py-1 text-13 font-medium text-primary">
              {label}
              <span className="text-tertiary tabular-nums">{items.length}</span>
            </h2>
            {items.map((idea) => (
              // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- dragged by mouse; its menu moves it too
              <article
                key={idea.id}
                aria-label={idea.title}
                draggable={idea.can_edit}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  setDragging(idea);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                className={cn(
                  "flex min-w-0 flex-col gap-2 rounded-md border border-subtle bg-surface-1 p-3",
                  idea.can_edit && "cursor-grab active:cursor-grabbing",
                  dragging?.id === idea.id && "opacity-50"
                )}
              >
                <div className="flex items-start gap-2">
                  <h3 className="min-w-0 flex-1 text-13 font-medium break-words text-primary">{idea.title}</h3>
                  {idea.can_edit && (
                    <CustomMenu
                      ellipsis
                      closeOnSelect
                      placement="bottom-end"
                      ariaLabel={t("agile.planning.actions_for", { title: idea.title })}
                    >
                      <CustomMenu.MenuItem onClick={() => onEdit(idea)}>{t("agile.planning.edit")}</CustomMenu.MenuItem>
                      {statuses
                        .filter((next) => next !== status)
                        .map((next) => (
                          <CustomMenu.MenuItem key={next} onClick={() => onMove(idea, next)}>
                            {t("agile.planning.move_to", { status: t(`agile.planning.idea_status.${next}`) })}
                          </CustomMenu.MenuItem>
                        ))}
                      <CustomMenu.MenuItem onClick={() => onDelete(idea)}>
                        {t("agile.planning.delete")}
                      </CustomMenu.MenuItem>
                    </CustomMenu>
                  )}
                </div>
                {idea.description && (
                  <p className="line-clamp-4 text-13 break-words whitespace-pre-wrap text-secondary">
                    {idea.description}
                  </p>
                )}
                {idea.goal_id && (
                  <p className="flex min-w-0 items-center gap-1.5 text-12 text-secondary">
                    <Target className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{goalTitle(idea.goal_id) ?? t("agile.planning.linked_to_goal")}</span>
                  </p>
                )}
                {idea.work_item && <WorkItemLink item={idea.work_item} workspaceSlug={workspaceSlug} />}
                {idea.can_edit && !idea.work_item && status !== "archived" && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    loading={converting === idea.id}
                    onClick={() => onConvert(idea)}
                  >
                    {t("create_work_item")}
                  </Button>
                )}
              </article>
            ))}
          </section>
        );
      })}
    </section>
  );
}
