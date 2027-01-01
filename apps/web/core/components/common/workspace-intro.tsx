// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useRef, useState } from "react";
import type { IWorkspace } from "@incursion/types";
import { useAppRouter } from "@/hooks/use-app-router";
import { edgeContext, isEdgeBackend } from "@/edge";
import { importPage } from "@/lib/preload-pages";
// oxlint-disable-next-line import/no-unassigned-import -- the intro styles
import "./workspace-intro.css";

/** How long the opening always plays. It can't be skipped: the workspace loads behind it. */
const PLAY_MS = 5_000;
/** Once the page is there, the longest it waits for the workspace's data; the page then shows it arriving. */
const DATA_MS = 3_000;
/** The circle that opens onto the workspace: `wi-open` in workspace-intro.css. */
const OPEN_MS = 800;

const EVENT = "incursion:workspace-created";

/** Plays the opening and moves to the new workspace. Call it once the workspace exists. */
export const openNewWorkspace = ({ name, slug }: Pick<IWorkspace, "name" | "slug">) =>
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { name, slug } }));

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One per third of the opening, so the wait teaches the three things people reach for first. */
const TIPS = [
  { keys: ["C"], text: "creates a work item from anywhere" },
  { keys: ["Ctrl", "K"], text: "finds any page, project or command" },
  { keys: ["?"], text: "at the top of a page explains it" },
];

/**
 * The opening of a new workspace: a small world travels its orbit and joins the large one, then the
 * mark opens onto the app. It lives at the app's root, so the workspace draws underneath while it
 * plays. Under reduced motion the same screen stands still for the same time.
 */
export function WorkspaceIntro() {
  const router = useAppRouter();
  const [workspace, setWorkspace] = useState<{ name: string; slug: string } | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const play = (event: Event) => setWorkspace((event as CustomEvent<{ name: string; slug: string }>).detail);
    window.addEventListener(EVENT, play);
    return () => window.removeEventListener(EVENT, play);
  }, []);

  useEffect(() => {
    if (!workspace) return;
    let isGone = false;
    const address = `/${workspace.slug}/`;

    const enter = async () => {
      // The router reloads the page it is on when a file of the next one fails, which left people on
      // the form. So load the files first, and open the address afresh if that does not work.
      const data = isEdgeBackend && edgeContext.copy(workspace.slug).catch(() => undefined);
      if (!(await importPage(address))) {
        window.location.assign(address);
        // The browser is leaving: never open onto the form in the meantime.
        return new Promise<never>(() => undefined);
      }
      router.push(address);
      return Promise.race([data, wait(DATA_MS)]);
    };

    const show = async () => {
      await Promise.all([wait(PLAY_MS), enter()]);
      if (isGone) return;
      setIsOpening(true);
      await wait(OPEN_MS);
      if (isGone) return;
      setWorkspace(null);
      setIsOpening(false);
    };
    void show();

    // The form is still underneath: without this, Enter would send it a second time.
    screen.current?.focus();
    const block = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", block, true);
    return () => {
      isGone = true;
      window.removeEventListener("keydown", block, true);
    };
  }, [workspace, router]);

  if (!workspace) return null;

  return (
    <div ref={screen} tabIndex={-1} className="wi" data-opening={isOpening || undefined}>
      <div className="wi__stage">
        <svg className="wi__mark" viewBox="-120 -120 240 240" aria-hidden="true">
          <circle className="wi__track" r="96" />
          <circle className="wi__path" r="96" pathLength="100" />
          <circle className="wi__core" r="40" />
          <g className="wi__traveller">
            <circle cy="-96" r="13" />
          </g>
        </svg>
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a notice, not a form's output */}
        <div role="status" className="wi__words">
          <p className="wi__name">{workspace.name}</p>
          <p className="wi__line">Getting your workspace ready</p>
        </div>
        <ul className="wi__tips">
          {TIPS.map(({ keys, text }) => (
            <li key={text}>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
              {text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
