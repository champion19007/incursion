// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
// oxlint-disable react/no-array-index-key -- the text is drawn as written and never reordered

import type { ReactNode } from "react";
import { cn } from "@plane/utils";

/** **bold** and `code` spans inside one line of agent text. */
const inlineSpans = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={index} className="font-semibold text-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={index} className="font-mono rounded bg-layer-1 px-1 py-0.5 text-12 text-primary">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });

const HEADING = /^#{1,3}\s+/;
const BULLET = /^[-*•]\s+/;

/** The agent's replies: paragraphs, short headings, bullet lists, bold and code. */
export function AgentProse({ content, className }: { content: string; className?: string }) {
  const blocks = content
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  return (
    <div className={cn("space-y-2.5 text-13 leading-relaxed text-secondary", className)}>
      {blocks.map((lines, blockIndex) => {
        if (lines.length === 1 && HEADING.test(lines[0]!)) {
          return (
            <p key={blockIndex} className="font-semibold text-primary">
              {lines[0]!.replace(HEADING, "")}
            </p>
          );
        }
        if (lines.every((line) => BULLET.test(line))) {
          return (
            <ul key={blockIndex} className="list-disc space-y-1 pl-4">
              {lines.map((line, index) => (
                <li key={index}>{inlineSpans(line.replace(BULLET, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <div key={blockIndex} className="space-y-1">
            {lines.map((line, index) => (
              <p key={index}>{inlineSpans(line)}</p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
