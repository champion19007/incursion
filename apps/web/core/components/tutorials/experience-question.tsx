// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import type { ComponentType } from "react";
import { Dialog } from "@headlessui/react";
import {
  BacklogIcon,
  BudgetIcon,
  CycleIcon,
  EpicIcon,
  GoalsIcon,
  IntakeIcon,
  PageIcon,
  ReportsIcon,
  WorkItemsIcon,
} from "@incursion/propel/icons";
import type { ISvgIcons } from "@incursion/propel/icons";
import { EModalWidth, ModalCore } from "@incursion/ui";
import { cn } from "@incursion/utils";
import type { TExperience } from "./progress";

// Three evenly spaced places on the orbit, and the faint path that leads up to each.
const ORBIT = [
  { x: 15, y: 39.59 },
  { x: 15, y: 8.41 },
  { x: 42, y: 24 },
];

/**
 * The two answers as one picture, from the logo's parts (solid worlds, a faint one, a thin gap where
 * they meet): a first world setting out, or the whole system. The centre stays still, the rest orbits.
 */
function Orbit({ full }: { full: boolean }) {
  return (
    <svg viewBox="0 0 48 48" fill="currentColor" className="size-12 shrink-0 sm:size-14" aria-hidden="true">
      <circle cx="24" cy="24" r="9" />
      <g
        className={cn(
          "origin-center animate-[spin_14s_linear_infinite] motion-reduce:animate-none",
          full ? "-rotate-45" : "rotate-195"
        )}
      >
        <circle
          cx="24"
          cy="24"
          r="18"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.45"
          strokeWidth="2.5"
          strokeDasharray={full ? "25.7 12" : "25.7 200"}
          strokeDashoffset="-6"
        />
        {ORBIT.slice(0, full ? 3 : 1).map(({ x, y }) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r="4" />
        ))}
      </g>
    </svg>
  );
}

type TTool = { icon: ComponentType<ISvgIcons>; name: string; about: string };

/**
 * One tool in the list. What it is shows on hover, on keyboard focus and on a tap: the shared Tooltip
 * does not open on touch screens, where many people see this dialog first.
 */
function Tool({ icon: Icon, name, about, alignRight }: TTool & { alignRight: boolean }) {
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`${name}: ${about}`}
        // A clicked tool keeps focus; let go of it, so its text does not stay open next to another one's.
        onMouseLeave={(event) => event.currentTarget.blur()}
        className="peer relative z-10 flex cursor-help items-center gap-2 rounded-sm text-13 text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong"
      >
        <Icon className="size-4 shrink-0" />
        {name}
      </button>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none invisible absolute bottom-full z-20 mb-1.5 w-56 rounded-lg border border-subtle-1 bg-layer-2 px-3 py-2 text-12 leading-5 text-primary opacity-0 shadow-overlay-200 transition-opacity duration-150 peer-focus:visible peer-focus:opacity-100 peer-[:hover]:visible peer-[:hover]:opacity-100",
          alignRight ? "right-0" : "left-0"
        )}
      >
        {about}
      </span>
    </div>
  );
}

type TAnswer = {
  value: TExperience;
  title: string;
  detail: string;
  toolsLabel: string;
  tools: TTool[];
};

// What a new project starts with after each answer: newProjectFeatures in lib/workspace-mode.ts.
const ANSWERS: TAnswer[] = [
  {
    value: "new",
    title: "This is new to me",
    detail: "Start small, with a tour of each page.",
    toolsLabel: "Your new projects have",
    tools: [
      {
        icon: WorkItemsIcon,
        name: "Work items",
        about: "A task, a bug or a request. Each one shows who has it and how far along it is.",
      },
      { icon: PageIcon, name: "Pages", about: "Documents kept next to the work: specs, meeting notes, decisions." },
      {
        icon: IntakeIcon,
        name: "Intake",
        about: "Requests from other people wait here until someone accepts or declines them.",
      },
    ],
  },
  {
    value: "experienced",
    title: "I know my way around",
    detail: "Start with every tool and no tours.",
    toolsLabel: "Your new projects also have",
    tools: [
      {
        icon: CycleIcon,
        name: "Sprints",
        about: "Short rounds of work, often two weeks. Plan what fits, then watch it get done.",
      },
      { icon: EpicIcon, name: "Epics", about: "Large pieces of work, split into smaller work items." },
      { icon: BacklogIcon, name: "Backlog", about: "Work that is waiting to be planned into a sprint." },
      { icon: GoalsIcon, name: "Goals", about: "What the team wants to reach, and ideas for getting there." },
      { icon: BudgetIcon, name: "Budget", about: "What the project may spend, and what it has spent so far." },
      {
        icon: ReportsIcon,
        name: "Reports",
        about: "Charts of how work moves: what got done, how fast, and what is left.",
      },
    ],
  },
];

/**
 * Asked once per person, on their first visit to a workspace: have they used a tool like this
 * before? The answer picks their layout (lib/layout-choice.ts) and whether the page tours start by
 * themselves (TutorialHost).
 */
export function ExperienceQuestion({ onAnswer }: { onAnswer: (experience: TExperience) => void }) {
  return (
    // Closing without an answer counts as "new": the tours can be skipped at any step.
    <ModalCore isOpen handleClose={() => onAnswer("new")} width={EModalWidth.XXL}>
      <div className="flex flex-col gap-6 p-5 sm:p-8">
        <div className="flex flex-col gap-1.5">
          <Dialog.Title className="text-20 font-semibold text-primary">Welcome to Incursion</Dialog.Title>
          <p className="text-14 text-secondary">Have you used a project tracker before?</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ANSWERS.map(({ value, title, detail, toolsLabel, tools }) => (
            <div
              key={value}
              className="relative flex flex-col gap-4 rounded-xl border border-subtle-1 p-4 text-primary transition-colors hover:border-accent-strong sm:p-5"
            >
              <div className="flex items-center gap-4 sm:flex-col sm:items-start">
                <Orbit full={value === "experienced"} />
                <div className="flex flex-col gap-1">
                  {/* Covers the whole card, under the tools. No press effect: scaling would shrink that area mid-click. */}
                  <button
                    type="button"
                    onClick={() => onAnswer(value)}
                    className="[scale:none]! text-left text-16 font-semibold outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-1 focus-visible:after:outline-accent-strong"
                  >
                    {title}
                  </button>
                  <p className="text-13 text-secondary">{detail}</p>
                </div>
              </div>
              <div className="flex flex-col gap-2.5 border-t border-subtle pt-4">
                <p className="text-12 text-tertiary">{toolsLabel}</p>
                <div className="grid auto-cols-fr grid-flow-col grid-rows-3 gap-y-2">
                  {tools.map((tool, index) => (
                    <Tool key={tool.name} {...tool} alignRight={index > 2} />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
        <p className="text-12 text-tertiary">
          Change this any time in Settings › Preferences. Restart the tours from Help.
        </p>
      </div>
    </ModalCore>
  );
}
