// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";
import { startPractice, startTour } from "./tutorial-host";
import { tourForPath, workspacePath } from "./tours";

/**
 * The ? next to a page title: what the page is for, a button to replay its tour, and the practice
 * project. Shows nothing on pages without a tour.
 */
export function PageHelp() {
  const { workspaceSlug } = useParams();
  const pathname = usePathname() ?? "";
  const tour = tourForPath(workspacePath(pathname, workspaceSlug?.toString() ?? ""));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !ref.current?.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!tour) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-tour="help-button"
        aria-label={`About ${tour.name}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="grid size-7 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
      >
        <CircleHelp className="size-4" />
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-30 flex w-80 flex-col gap-3 rounded-lg border border-subtle bg-surface-1 p-4 text-left shadow-raised-200">
          <div>
            <p className="text-14 font-bold text-primary">{tour.name}</p>
            <p className="font-normal mt-1 text-13 leading-5 text-secondary">{tour.about}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                startTour(tour.id);
              }}
              className="h-[30px] rounded-md border border-accent-strong bg-accent-primary px-3 text-13 font-semibold text-on-accent hover:bg-accent-primary-hover"
            >
              Take the tour
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                startPractice();
              }}
              className="h-[30px] rounded-md border border-subtle bg-surface-1 px-3 text-13 font-semibold text-primary hover:bg-layer-1-hover"
            >
              Practice with sample data
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
