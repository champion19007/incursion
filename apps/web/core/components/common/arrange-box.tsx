// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react";
import { GripVertical, Plus, X, type LucideIcon } from "lucide-react";
import { Button } from "@incursion/propel/button";
import { EModalWidth, ModalCore } from "@incursion/ui";
import { cn } from "@incursion/utils";
import { place, type TArrangement } from "./arrange";

export type TPart<K extends string> = {
  key: K;
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Where it goes when added. */ area?: number;
};
export type TArea = { label: string; className?: string; /** Parts sit side by side, as on the page. */ row?: boolean };

type TProps<K extends string> = {
  parts: readonly TPart<K>[];
  areas: readonly TArea[];
  value: TArrangement<K>;
  onChange: (next: TArrangement<K>) => void;
};

const ARROWS: Record<string, [area: number, index: number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

/**
 * A small map of a page: drag its parts between the areas, take them off, or add the hidden ones
 * below. With a finger, a part is dragged by its handle, so the rest of it still scrolls the page.
 * With a keyboard, the arrow keys on the handle move it.
 */
export function ArrangeBox<K extends string>({ parts, areas, value, onChange }: TProps<K>) {
  const [dragged, setDragged] = useState<K | null>(null);
  const [target, setTarget] = useState<{ area: number; index: number } | null>(null);
  const handles = useRef(new Map<K, HTMLButtonElement>());
  const moved = useRef<K | null>(null);

  // A part moved to another area is a new element: keep the keyboard on its handle.
  useEffect(() => {
    if (moved.current) handles.current.get(moved.current)?.focus();
    moved.current = null;
  });

  const hidden = parts.filter((part) => !value.some((keys) => keys.includes(part.key)));

  const aim = (area: number, index: number) => {
    if (target?.area !== area || target.index !== index) setTarget({ area, index });
  };
  /** The place before or after a part, whichever half of it the pointer is on. */
  const beside = (part: Element, at: { clientX: number; clientY: number }, area: number, index: number) => {
    const box = part.getBoundingClientRect();
    const after = areas[area]!.row ? at.clientX > box.left + box.width / 2 : at.clientY > box.top + box.height / 2;
    return after ? index + 1 : index;
  };
  const over = (event: DragEvent, area: number, index: number) => {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    aim(area, index);
  };
  const overPart = (event: DragEvent<HTMLElement>, area: number, index: number) =>
    over(event, area, beside(event.currentTarget, event, area, index));
  // Phones do not reliably start a browser drag from a touch, so a finger is followed here.
  const onFinger = (event: PointerEvent) => {
    if (!dragged || event.pointerType === "mouse") return;
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const section = under?.closest<HTMLElement>("[data-area]");
    if (!section) return setTarget(null);
    const area = Number(section.dataset.area);
    const part = under?.closest<HTMLElement>("[data-index]");
    aim(area, part ? beside(part, event, area, Number(part.dataset.index)) : (value[area]?.length ?? 0));
  };
  const end = () => {
    setDragged(null);
    setTarget(null);
  };
  const drop = () => {
    if (dragged && target) onChange(place(value, dragged, target.area, target.index));
    end();
  };
  const onKey = (event: KeyboardEvent, key: K, area: number, index: number) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    const [across, along] = areas.length === 1 && arrow[0] ? [0, arrow[0]] : arrow;
    const nextArea = area + across;
    if (!value[nextArea] || index + along < 0) return;
    moved.current = key;
    onChange(place(value, key, nextArea, across ? index : along > 0 ? index + 2 : index - 1));
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 md:grid-cols-3">
        {areas.map((area, areaIndex) => {
          const keys = value[areaIndex] ?? [];
          return (
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- a drop target; the handles have the keys
            <section
              key={area.label}
              data-area={areaIndex}
              aria-label={area.label}
              className={cn(
                "flex min-w-0 flex-col gap-2 rounded-lg bg-layer-1 p-3 transition-colors",
                target?.area === areaIndex && "bg-layer-1-hover",
                area.className
              )}
              onDragOver={(event) => over(event, areaIndex, keys.length)}
              onDrop={(event) => {
                event.preventDefault();
                drop();
              }}
            >
              <h3 className="text-12 text-tertiary">{area.label}</h3>
              <ul className={cn("grid flex-1 content-start gap-2", area.row && "sm:grid-cols-2")}>
                {keys.map((key, index) => {
                  const part = parts.find((one) => one.key === key);
                  if (!part) return null;
                  const Icon = part.icon;
                  const before = target?.area === areaIndex && target.index === index;
                  const after = target?.area === areaIndex && index === keys.length - 1 && target.index === keys.length;
                  return (
                    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- dragged by mouse; the handle has the keys
                    <li
                      key={key}
                      data-index={index}
                      draggable
                      title={part.hint}
                      onDragStart={(event) => {
                        // A finger already has it (onFinger).
                        if (dragged) return event.preventDefault();
                        event.dataTransfer.effectAllowed = "move";
                        // Firefox only starts a drag that carries something.
                        event.dataTransfer.setData("text/plain", part.label);
                        setDragged(key);
                      }}
                      onDragEnd={end}
                      onDragOver={(event) => overPart(event, areaIndex, index)}
                      className={cn(
                        "relative flex h-10 min-w-0 cursor-grab items-center gap-2 rounded-md border border-subtle bg-surface-1 pr-1 pl-1.5 text-13 text-primary",
                        dragged === key && "opacity-40"
                      )}
                    >
                      {(before || after) && (
                        <span
                          aria-hidden
                          className={cn(
                            "absolute rounded-full bg-accent-primary",
                            area.row ? "inset-y-0 w-0.5" : "inset-x-0 h-0.5",
                            area.row ? (after ? "-right-1.5" : "-left-1.5") : after ? "-bottom-1.5" : "-top-1.5"
                          )}
                        />
                      )}
                      <button
                        type="button"
                        ref={(node) => {
                          if (node) handles.current.set(key, node);
                          else handles.current.delete(key);
                        }}
                        onKeyDown={(event) => onKey(event, key, areaIndex, index)}
                        onPointerDown={(event) => event.pointerType !== "mouse" && setDragged(key)}
                        onPointerMove={onFinger}
                        onPointerUp={(event) => event.pointerType !== "mouse" && drop()}
                        onPointerCancel={end}
                        aria-label={`Move ${part.label} with the arrow keys`}
                        className="grid h-7 w-5 shrink-0 cursor-grab touch-none place-items-center rounded text-placeholder max-md:h-9 max-md:w-8"
                      >
                        <GripVertical className="size-3.5" aria-hidden />
                      </button>
                      <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{part.label}</span>
                      <button
                        type="button"
                        onClick={() => onChange(place(value, key, -1))}
                        aria-label={`Hide ${part.label}`}
                        title="Hide"
                        className="grid size-7 shrink-0 place-items-center rounded text-tertiary hover:bg-layer-transparent-hover hover:text-primary"
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </li>
                  );
                })}
                {keys.length === 0 && (
                  <li className="grid h-10 place-items-center rounded-md border border-dashed border-subtle text-12 text-placeholder">
                    Drag something here
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {hidden.length > 0 && (
        <section aria-label="Hidden">
          <h3 className="mb-2 text-13 font-medium text-primary">Add more</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {hidden.map((part) => {
              const Icon = part.icon;
              return (
                <li key={part.key}>
                  <button
                    type="button"
                    onClick={() => onChange(place(value, part.key, part.area ?? 0))}
                    aria-label={`Add ${part.label}`}
                    className="flex w-full items-center gap-3 rounded-lg border border-subtle p-3 text-left hover:bg-layer-transparent-hover"
                  >
                    <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-13 text-primary">{part.label}</span>
                      <span className="block text-12 text-tertiary">{part.hint}</span>
                    </span>
                    <Plus className="size-4 shrink-0 text-tertiary" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** The arrange box in a dialog, with a way back to the usual layout. */
export function ArrangeDialog<K extends string>({
  title,
  isOpen,
  onClose,
  onReset,
  ...box
}: TProps<K> & { title: string; isOpen: boolean; onClose: () => void; onReset: () => void }) {
  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} width={EModalWidth.XXXXL}>
      <div className="flex max-h-[85vh] flex-col">
        <div className="px-6 pt-5 pb-4">
          <h2 className="text-16 font-semibold text-primary">{title}</h2>
          <p className="mt-1 text-13 text-tertiary">
            Drag things where you want them. The page changes as you go, and this browser remembers it.
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
          <ArrangeBox {...box} />
        </div>
        <div className="flex items-center justify-between border-t border-subtle px-6 py-4">
          <Button variant="ghost" onClick={onReset}>
            Reset
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}
