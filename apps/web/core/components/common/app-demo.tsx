// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// The app at work, played like a short film: a pointer adds a work item, moves it along the board,
// changes the view and opens a document, over and over. It is drawn, not recorded, so it is sharp
// at any size, follows light and dark, and carries the name being typed beside it.

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check } from "lucide-react";
import { BoardLayoutIcon, ListLayoutIcon, PriorityIcon, TimelineLayoutIcon } from "@incursion/propel/icons";
import { cn } from "@incursion/utils";
import { COLUMNS, PreviewSidebar } from "@/components/common/app-preview";
import { isMotionReduced } from "@/lib/open-motion";
import type { TTool } from "@/lib/project-kinds";

type TView = "list" | "kanban" | "timeline" | "docs";
type TItem = { id: number; title: string; column: number; priority: "urgent" | "high" | "medium" | "low"; bar: string };
type TScene = { view: TView; items: TItem[]; isAdding: boolean; typed: string; held?: number; chapter: number };

const NEW_TITLE = "Design the sign-up page";
const DOC_TEXT = "Everything the team needs to know before launch day, next to the work itself.";
const ITEMS: TItem[] = [
  { id: 1, title: "Write the release notes", column: 0, priority: "low", bar: "col-start-7 col-span-4" },
  { id: 2, title: "Fix the slow search", column: 1, priority: "urgent", bar: "col-start-3 col-span-5" },
  { id: 3, title: "Pick the launch date", column: 2, priority: "medium", bar: "col-start-1 col-span-3" },
  { id: 4, title: "Test on phones", column: 1, priority: "medium", bar: "col-start-5 col-span-4" },
  { id: 5, title: "Choose the plan names", column: 2, priority: "low", bar: "col-start-2 col-span-4" },
];
const NEW_ITEM: TItem = { id: 6, title: NEW_TITLE, column: 0, priority: "high", bar: "col-start-4 col-span-6" };

const FIRST: TScene = { view: "kanban", items: ITEMS, isAdding: false, typed: "", chapter: 0 };
/** What stands still for people who asked for less motion. */
const STILL: TScene = { ...FIRST, items: [...ITEMS, NEW_ITEM] };

const CHAPTERS = ["Add work", "Move it along", "Change the view", "Write it down"];
const LAYOUTS = [
  { key: "list", icon: ListLayoutIcon },
  { key: "kanban", icon: BoardLayoutIcon },
  { key: "timeline", icon: TimelineLayoutIcon },
] as const;

/** The film is laid out at this size and scaled to the room it gets. */
const WIDTH = 860;
const HEIGHT = 540;
const GLIDE = { duration: 750, easing: "cubic-bezier(0.65, 0, 0.2, 1)" };

const Dot = ({ column }: { column: number }) => (
  <span className={cn("size-2.5 shrink-0 rounded-full", COLUMNS[column]!.dot)} />
);

const Card = ({ item, isHeld }: { item: TItem; isHeld: boolean }) => (
  <div
    data-demo={`item-${item.id}`}
    className={cn(
      "relative space-y-2 rounded-lg border border-subtle-1 bg-layer-2 p-3 transition-[box-shadow,rotate] duration-200",
      isHeld ? "z-10 rotate-2 shadow-raised-300" : "shadow-raised-100"
    )}
  >
    <span className="block text-11 text-tertiary">{`WORK-${item.id}`}</span>
    <span className="block text-13 leading-[18px] font-semibold text-primary">{item.title}</span>
    <PriorityIcon priority={item.priority} withContainer size={12} containerClassName="w-fit" />
  </div>
);

const Caret = () => <span className="ml-px inline-block h-[1.1em] w-px translate-y-[0.2em] bg-accent-primary" />;

const Views = ({ scene: { view, items, held, typed } }: { scene: TScene }) => {
  if (view === "docs")
    return (
      <div data-demo="doc" className="mx-auto max-w-md space-y-4 pt-6">
        <p className="text-24 font-semibold tracking-tight text-primary">Launch plan</p>
        <p className="min-h-12 text-14 leading-6 text-secondary">
          {typed}
          <Caret />
        </p>
        {items.map((item) => (
          <span key={item.id} className="flex items-center gap-2.5 text-14 text-primary">
            <span
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-sm border border-strong",
                item.column === 2 && "border-transparent bg-accent-primary text-on-accent"
              )}
            >
              {item.column === 2 && <Check className="size-3" strokeWidth={3} />}
            </span>
            {item.title}
            <span className="text-12 text-tertiary">{`WORK-${item.id}`}</span>
          </span>
        ))}
      </div>
    );
  if (view === "list")
    return (
      <div className="divide-y divide-subtle">
        {COLUMNS.flatMap((column, at) => [
          <span
            key={column.name}
            className="flex h-9 items-center gap-2 bg-layer-1 px-3 text-13 font-semibold text-primary"
          >
            <Dot column={at} />
            {column.name}
          </span>,
          ...items
            .filter((item) => item.column === at)
            .map((item) => (
              <span key={item.id} className="flex h-11 items-center gap-3 px-3 text-13 text-primary">
                <span className="w-14 shrink-0 text-11 text-tertiary">{`WORK-${item.id}`}</span>
                <span className="flex-1 truncate font-medium">{item.title}</span>
                <PriorityIcon priority={item.priority} withContainer size={12} />
              </span>
            )),
        ])}
      </div>
    );
  if (view === "timeline")
    return (
      <div className="relative h-full">
        <div className="absolute inset-0 grid grid-cols-5 divide-x divide-subtle border-b border-subtle text-12 text-tertiary">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((day) => (
            <span key={day} className="px-2.5 pt-2">
              {day}
            </span>
          ))}
        </div>
        <div className="relative space-y-3 pt-12">
          {items.map((item) => (
            <div key={item.id} className="grid grid-cols-10 px-1">
              <span
                className={cn(
                  "flex h-9 items-center gap-2 rounded-md border border-subtle-1 bg-layer-2 px-2.5 text-12 font-medium text-primary shadow-raised-100",
                  item.bar
                )}
              >
                <Dot column={item.column} />
                <span className="truncate">{item.title}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className="grid h-full grid-cols-3 gap-3">
      {COLUMNS.map((column, at) => (
        <div key={column.name} className="min-w-0 space-y-2 rounded-lg bg-layer-1 p-2">
          <span className="flex h-7 items-center gap-2 px-1 text-13 font-medium text-primary">
            <Dot column={at} />
            {column.name}
            <span className="text-12 text-tertiary">{items.filter((item) => item.column === at).length}</span>
          </span>
          {items
            .filter((item) => item.column === at)
            .map((item) => (
              <Card key={item.id} item={item} isHeld={held === item.id} />
            ))}
        </div>
      ))}
    </div>
  );
};

type Props = { workspace: string; address: string; project: string; tools: TTool[]; className?: string };

export function AppDemo({ workspace, address, project, tools, className }: Props) {
  const [isStill] = useState(isMotionReduced);
  const [scene, setScene] = useState<TScene>(isStill ? STILL : FIRST);
  const [scale, setScale] = useState(1);
  const room = useRef<HTMLDivElement>(null);
  const camera = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);

  // Fits the film to its room. Hidden on small screens, the room is 0 wide and the film waits.
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / WIDTH));
    observer.observe(room.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (isStill) return;
    let isOver = false;
    const find = (name: string) => camera.current!.querySelector<HTMLElement>(`[data-demo="${name}"]`);
    const show = (change: Partial<TScene>) => flushSync(() => setScene((now) => ({ ...now, ...change })));

    /** Counts only the time the film is on screen. Throws to end the script when the page goes. */
    const wait = async (ms: number) => {
      for (let left = ms; left > 0;) {
        const started = performance.now();
        // oxlint-disable-next-line no-await-in-loop -- one short step after another
        await new Promise((resolve) => setTimeout(resolve, Math.min(left, 100)));
        if (isOver) throw new Error("over");
        if (!document.hidden && room.current!.offsetWidth > 0) left -= performance.now() - started;
      }
    };

    /** The middle of something in the film's own size, but at most `reach` in from its left: where a hand would point. */
    const placeOf = (element: HTMLElement, reach = 90) => {
      const outer = camera.current!.getBoundingClientRect();
      const inner = element.getBoundingClientRect();
      const ratio = outer.width / WIDTH;
      return {
        x: (inner.left - outer.left + Math.min(inner.width / 2, reach * ratio)) / ratio,
        y: (inner.top - outer.top + inner.height / 2) / ratio,
      };
    };
    const glide = (element: HTMLElement) => {
      const { x, y } = placeOf(element);
      pointer.current!.style.transform = `translate(${x}px, ${y}px)`;
    };
    /** Moves in on something, or with no name back out, without ever showing past the film's edge. */
    const zoom = (name?: string, by = 1.4) => {
      const target = name && find(name);
      const { x, y } = target ? placeOf(target, WIDTH) : { x: 0, y: 0 };
      const size = target ? by : 1;
      const keep = (at: number, length: number) =>
        Math.min(0, Math.max(length - length * size, length / 2 - at * size));
      camera.current!.style.transform = `translate(${keep(x, WIDTH)}px, ${keep(y, HEIGHT)}px) scale(${size})`;
    };
    const type = async (text: string, ms: number) => {
      for (let length = 1; length <= text.length; length += 1) {
        show({ typed: text.slice(0, length) });
        // oxlint-disable-next-line no-await-in-loop -- one letter after another
        await wait(ms);
      }
    };
    const press = async (name: string) => {
      const target = find(name);
      if (target) glide(target);
      await wait(GLIDE.duration + 80);
      pointer.current!.querySelector("i")!.animate(
        [
          { transform: "scale(0.3)", opacity: 0.45 },
          { transform: "scale(1.5)", opacity: 0 },
        ],
        { duration: 450, easing: "ease-out" }
      );
      pointer
        .current!.querySelector("svg")!
        .animate([{ scale: 1 }, { scale: 0.82 }, { scale: 1 }], { duration: 240, easing: "ease-out" });
      await wait(140);
    };
    const appear = (name: string, from: string) =>
      find(name)?.animate(
        [
          { opacity: 0, transform: from },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 280,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        }
      );
    const open = async (view: TView, name: string, chapter: number) => {
      await press(name);
      show({ view, chapter });
      appear("page", "translateY(8px)");
    };
    /** The card is put in its new column at once, then travels there from where it was, under the pointer. */
    const drag = async (id: number, column: number) => {
      await press(`item-${id}`);
      show({ held: id, chapter: 1 });
      await wait(180);
      const from = placeOf(find(`item-${id}`)!);
      flushSync(() =>
        setScene((now) => ({
          ...now,
          items: [
            ...now.items.filter((item) => item.id !== id),
            { ...now.items.find((item) => item.id === id)!, column },
          ],
        }))
      );
      const card = find(`item-${id}`)!;
      const to = placeOf(card);
      glide(card);
      card.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: "none" }], GLIDE);
      await wait(GLIDE.duration + 60);
      show({ held: undefined });
      await wait(650);
    };

    const play = async () => {
      for (;;) {
        /* oxlint-disable no-await-in-loop -- a script: one thing happens after another */
        show(FIRST);
        appear("page", "translateY(8px)");
        await wait(900);

        await press("new");
        show({ isAdding: true });
        appear("dialog", "translateY(10px) scale(0.98)");
        zoom("dialog");
        await wait(700);
        await type(NEW_TITLE, 48);
        await wait(250);
        await press("create");
        show({ isAdding: false, typed: "", items: [...ITEMS, NEW_ITEM] });
        appear("item-6", "translateY(-8px)");
        zoom();
        await wait(1100);

        await drag(6, 1);

        await open("list", "list", 2);
        await wait(1700);
        await open("timeline", "timeline", 2);
        await wait(2000);

        await open("docs", "docs", 3);
        zoom("doc", 1.3);
        await wait(700);
        await type(DOC_TEXT, 26);
        await wait(1400);
        zoom();
        await wait(500);

        await open("kanban", "items", 1);
        await wait(300);
        await drag(6, 2);
        await wait(1200);
        /* oxlint-enable no-await-in-loop */
      }
    };
    play().catch((error: unknown) => {
      if (!isOver) throw error;
    });
    return () => {
      isOver = true;
    };
  }, [isStill]);

  return (
    <div className={cn("w-full", className)}>
      {/* A film of what the page's own words say, so screen readers skip it. */}
      <div ref={room} aria-hidden="true" className="w-full" style={{ height: HEIGHT * scale }}>
        <div
          className="origin-top-left overflow-hidden rounded-xl bg-canvas shadow-raised-300 outline outline-subtle-1 select-none"
          style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}
        >
          <div
            ref={camera}
            className="relative flex size-full origin-top-left flex-col transition-transform duration-900 ease-[cubic-bezier(0.65,0,0.2,1)]"
          >
            <div className="flex h-9 shrink-0 items-center justify-center border-b border-subtle px-4 text-12 text-tertiary">
              <span className="truncate">{address}</span>
            </div>
            <div className="flex min-h-0 flex-1">
              <PreviewSidebar
                workspace={workspace}
                project={project}
                tools={tools}
                active={scene.view === "docs" ? "docs" : "items"}
                className="w-48"
              />
              <div className="my-2 mr-2 flex min-w-0 flex-1 flex-col rounded-lg border border-subtle bg-surface-1">
                <div className="flex h-11 shrink-0 items-center justify-between border-b border-subtle px-4 text-13 font-semibold text-primary">
                  {scene.view === "docs" ? "Docs" : "Work items"}
                  {scene.view !== "docs" && (
                    <span className="flex gap-0.5 rounded-md border border-subtle p-0.5">
                      {LAYOUTS.map(({ key, icon: Icon }) => (
                        <span
                          key={key}
                          data-demo={key}
                          className={cn(
                            "grid h-6 w-7 place-items-center rounded-sm text-secondary",
                            scene.view === key && "bg-layer-transparent-active text-primary"
                          )}
                        >
                          <Icon className="size-3.5" />
                        </span>
                      ))}
                    </span>
                  )}
                </div>
                <div data-demo="page" className="min-h-0 flex-1 p-3">
                  <Views scene={scene} />
                </div>
              </div>
            </div>
            {scene.isAdding && (
              <div className="absolute inset-0 grid place-items-center">
                <span className="absolute inset-0 bg-backdrop opacity-50" />
                <div
                  data-demo="dialog"
                  className="relative w-[26rem] space-y-4 rounded-xl border border-subtle-1 bg-surface-1 p-5 shadow-raised-300"
                >
                  <p className="text-12 text-tertiary">New work item in {project}</p>
                  <p className="flex h-7 items-center text-18 font-semibold text-primary">
                    {scene.typed}
                    <Caret />
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-12 text-secondary">
                      <Dot column={0} />
                      Todo
                      <PriorityIcon priority="high" withContainer size={12} />
                    </span>
                    <span
                      data-demo="create"
                      className="rounded-md bg-accent-primary px-3 py-1.5 text-13 font-medium text-on-accent"
                    >
                      Create
                    </span>
                  </div>
                </div>
              </div>
            )}
            <span
              ref={pointer}
              className={cn("pointer-events-none absolute top-0 left-0 z-20", isStill && "hidden")}
              style={{
                transform: `translate(${WIDTH * 0.6}px, ${HEIGHT * 0.7}px)`,
                transition: `transform ${GLIDE.duration}ms ${GLIDE.easing}`,
              }}
            >
              <i className="absolute -top-5 -left-5 size-10 rounded-full bg-accent-primary opacity-0" />
              <svg viewBox="0 0 24 24" className="relative size-6 origin-top-left drop-shadow-md">
                <path
                  d="M2 1.5v17l4.6-4.2 3 6.9 3.2-1.4-3-6.7h6.4z"
                  fill="#0a0a0a"
                  stroke="#fff"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </div>
        </div>
      </div>
      <ol aria-hidden="true" className={cn("mt-5 flex flex-wrap gap-x-5 gap-y-1 text-13", isStill && "hidden")}>
        {CHAPTERS.map((chapter, at) => (
          <li
            key={chapter}
            className={cn(
              "transition-colors duration-300",
              at === scene.chapter ? "font-semibold text-primary" : "text-tertiary"
            )}
          >
            {chapter}
          </li>
        ))}
      </ol>
    </div>
  );
}
