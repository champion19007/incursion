/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { Link } from "react-router";
import { CustomMenu } from "@incursion/ui";
import { useAgentGuide } from "./use-agent-guide";

type Props = {
  workspaceSlug: string;
  /** What is in the message box, and how to change it. */
  message: string;
  onMessage: (message: string) => void;
  button: ReactNode;
};

/** The workspace's saved messages. Choosing one puts it in the message box, to read and change first. */
export function SkillMenu({ workspaceSlug, message, onMessage, button }: Props) {
  const { guide } = useAgentGuide(workspaceSlug);
  if (!guide) return null;
  return (
    <CustomMenu
      placement="top-start"
      maxHeight="lg"
      closeOnSelect
      optionsClassName="w-64"
      ariaLabel="Skills"
      customButton={button}
    >
      {guide.skills.map(({ id, name, prompt }) => (
        <CustomMenu.MenuItem key={id} onClick={() => onMessage([message.trim(), prompt].filter(Boolean).join("\n\n"))}>
          <span className="block truncate">{name}</span>
        </CustomMenu.MenuItem>
      ))}
      <p className="px-1 pt-2 pb-1 text-12 text-tertiary">
        {guide.skills.length === 0 && "Save what you often ask the agent, and pick it here. "}
        <Link to={`/${workspaceSlug}/settings/agent/`} className="underline underline-offset-2 hover:text-primary">
          {guide.skills.length === 0 ? "Add a skill" : "Manage skills"}
        </Link>
      </p>
    </CustomMenu>
  );
}
