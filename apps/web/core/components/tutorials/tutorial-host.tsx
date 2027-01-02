// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useCallback, useEffect, useRef, useState } from "react";
import { observer } from "mobx-react";
import { useParams, usePathname } from "next/navigation";
import { driver } from "driver.js";
// oxlint-disable-next-line import/no-unassigned-import -- the tour library's base styles
import "driver.js/dist/driver.css";
import { EIssuesStoreType } from "@incursion/types";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { useCycle } from "@/hooks/store/use-cycle";
import { useIssues } from "@/hooks/store/use-issues";
import { useProject } from "@/hooks/store/use-project";
import { useUser } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
import { createPracticeProject } from "./practice";
import { layoutFromExperience, setLayout } from "@/lib/layout-choice";
import { ExperienceQuestion } from "./experience-question";
import { answerExperience, markTourDone, readProgress, shouldAutoStart, skipAllTours } from "./progress";
import type { TExperience } from "./progress";
import type { TTour } from "./tours";
import { TOURS, tourForPath, workspacePath } from "./tours";

/** Events the ? buttons and the Help menu send to start a tour or the practice project. */
export const TOUR_EVENT = "qq:tour";
export const PRACTICE_EVENT = "qq:practice";
export const startTour = (id: string) => window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: id }));
export const startPractice = () => window.dispatchEvent(new Event(PRACTICE_EVENT));

/** A step's element, only when it is actually on screen (a collapsed sidebar's links are not). */
const visibleTarget = (target?: string) => {
  if (!target) return undefined;
  // The first copy that is on screen: phones and desktops can each hide one of two, and a phone's
  // closed menu keeps its links, inert.
  return [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)].find((element) => {
    const rect = element.getBoundingClientRect();
    return (
      !element.closest("[inert]") &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > 0 &&
      rect.left < window.innerWidth
    );
  });
};

/** The layout switch on screen, which phones and project types without that layout do not have. */
const layoutButton = (layout: string) => visibleTarget(`layout-${layout}`);
const showLayout = (layout?: string) => {
  const button = layout && layoutButton(layout);
  if (button && button.getAttribute("aria-pressed") !== "true") button.click();
};
const currentLayout = () =>
  document.querySelector<HTMLElement>('[data-tour^="layout-"][aria-pressed="true"]')?.dataset.tour?.slice(7);

/** An opening is still playing over the app (startup-intro.tsx, workspace-intro.tsx). */
const isOpening = () => document.querySelector(".qq-intro, .wi") !== null;

const footerButton = (label: string, className: string, onClick: () => void) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.className = className;
  button.addEventListener("click", onClick);
  return button;
};

/**
 * Asks once whether the person has used a tool like this before, then starts each page's tour the
 * first time someone new opens it (unless they chose "Skip all tutorials"),
 * replays a tour when a ? button asks, and creates the practice project. Mounted once per workspace.
 */
export const TutorialHost = observer(function TutorialHost() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const pathname = usePathname() ?? "";
  const router = useAppRouter();
  const { data: user } = useUser();
  const userId = user?.id;
  const { createProject, joinedProjectIds, getPartialProjectById, fetchStatus } = useProject();
  const {
    issues: { createIssue },
  } = useIssues(EIssuesStoreType.PROJECT);
  const { createCycle } = useCycle();
  const running = useRef(false);
  const activeTour = useRef<ReturnType<typeof driver> | null>(null);
  // The answer to "Have you used a tool like this before?", read once the person is known.
  const [experience, setExperience] = useState<TExperience | null | undefined>(undefined);
  useEffect(() => {
    if (userId) setExperience(readProgress(userId).experience);
  }, [userId]);

  const practice = useCallback(async () => {
    if (!slug) return;
    try {
      const projectId = await createPracticeProject({
        projects: joinedProjectIds.flatMap((id) => {
          const project = getPartialProjectById(id);
          return project ? [{ id, name: project.name, identifier: project.identifier }] : [];
        }),
        createProject: (data) => createProject(slug, data),
        createWorkItem: (id, data) => createIssue(slug, id, data),
        createCycle: (id, data) => createCycle(slug, id, data),
      });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Practice project ready",
        message: "Each work item says what to try. Delete the project from its settings when you are done.",
      });
      router.push(`/${slug}/projects/${projectId}/issues/`);
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not create the practice project", message: "Try again." });
    }
  }, [slug, joinedProjectIds, getPartialProjectById, createProject, createIssue, createCycle, router]);

  const run = useCallback(
    (tour: TTour) => {
      if (!userId || running.current) return;
      running.current = true;
      const steps = tour.steps.filter(
        (step) => (!step.onlyIfShown || visibleTarget(step.target)) && (!step.layout || layoutButton(step.layout))
      );
      const last = steps.length - 1;
      const startLayout = currentLayout();
      const tourDriver = driver({
        popoverClass: "qq-tour",
        showProgress: steps.length > 1,
        progressText: "{{current}} of {{total}}",
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: "Done",
        // A stray click on the dimmed page moves on instead of ending (and marking done) the tour;
        // ×, Esc and the two skip links still close it.
        overlayClickBehavior: "nextStep",
        stagePadding: 6,
        stageRadius: 10,
        steps: steps.map((step, index) => ({
          element: () => visibleTarget(step.target) as Element,
          onHighlightStarted: () => showLayout(step.layout),
          // No Back on the first step: there is nothing before it.
          popover: {
            title: step.title,
            description: step.body,
            showButtons: index === 0 ? ["next", "close"] : ["next", "previous", "close"],
          },
        })),
        onPopoverRender: (popover, { state }) => {
          // Two ways out at every step: this tour only, or every tutorial.
          const skips = document.createElement("div");
          skips.className = "qq-tour-skips";
          skips.append(
            footerButton("Skip this tour", "qq-tour-link", () => tourDriver.destroy()),
            footerButton("Skip all tutorials", "qq-tour-link", () => {
              skipAllTours(userId);
              tourDriver.destroy();
            })
          );
          // The last welcome step's main action, full width above Back and Done.
          if (tour.offerPractice && state.activeIndex === last) {
            popover.footer.before(
              footerButton("Create practice project", "qq-tour-practice", () => {
                tourDriver.destroy();
                void practice();
              })
            );
          }
          popover.wrapper.append(skips);
        },
        onDestroyed: () => {
          markTourDone(userId, tour.id);
          if (steps.some((step) => step.layout)) showLayout(startLayout);
          running.current = false;
          activeTour.current = null;
        },
      });
      activeTour.current = tourDriver;
      tourDriver.drive();
    },
    [userId, practice]
  );

  // First visit to a page with a tour: start it once the page has drawn. Not in automated browsers
  // (Playwright, Selenium set navigator.webdriver): the overlay would block every scripted click.
  // Before the workspace has a project only the welcome tour runs: the others point at things a project fills in.
  const hasProject = joinedProjectIds.length > 0;
  // Until the projects are known, Home cannot say whether it shows its panels or the project setup.
  const isLoaded = Boolean(fetchStatus);
  useEffect(() => {
    if (!userId || !slug || !experience || !isLoaded || navigator.webdriver) return;
    const tour = tourForPath(workspacePath(pathname, slug));
    if (!tour || (!hasProject && tour.id !== "welcome")) return;
    if (!shouldAutoStart(readProgress(userId), tour.id)) return;
    const start = () => {
      if (isOpening()) timer = window.setTimeout(start, 500);
      else run(tour);
    };
    let timer = window.setTimeout(start, 1200);
    return () => window.clearTimeout(timer);
  }, [pathname, slug, userId, isLoaded, hasProject, experience, run]);

  // A tour belongs to its page: leaving the page ends it (and counts as seen), so its popup does not
  // float over the next one.
  useEffect(() => () => activeTour.current?.destroy(), [pathname]);

  // Replays from the ? buttons, and the practice project from the Help menu.
  useEffect(() => {
    const onTour = (event: Event) => {
      const tour = TOURS.find((value) => value.id === (event as CustomEvent<string>).detail);
      if (tour) run(tour);
    };
    const onPractice = () => void practice();
    window.addEventListener(TOUR_EVENT, onTour);
    window.addEventListener(PRACTICE_EVENT, onPractice);
    return () => {
      window.removeEventListener(TOUR_EVENT, onTour);
      window.removeEventListener(PRACTICE_EVENT, onPractice);
    };
  }, [run, practice]);

  // Asked once per person (not in automated browsers, like the tours).
  if (!userId || !slug || experience !== null || navigator.webdriver) return null;
  return (
    <ExperienceQuestion
      onAnswer={(answer) => {
        answerExperience(userId, answer);
        setLayout(userId, layoutFromExperience(answer));
        setExperience(answer);
      }}
    />
  );
});
