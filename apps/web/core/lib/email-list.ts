// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { checkEmailValidity } from "@incursion/utils";

/** Addresses already accepted, and what is still being typed. */
export type TEmailList = { emails: string[]; draft: string };

export const NO_EMAILS: TEmailList = { emails: [], draft: "" };

/**
 * Moves every address in the draft into the list, once each. Takes what people paste from a mail
 * app or a spreadsheet: commas, semicolons, new lines, spaces, and "Ana Lee <ana@example.com>".
 * Whatever is not an address stays in the draft, so it can be corrected.
 */
export const takeDraft = ({ emails, draft }: TEmailList): TEmailList => {
  const parts = draft
    .split(/[,;\n\t]+/)
    .flatMap((part) => /<([^<>]+)>/.exec(part)?.[1]?.trim() ?? part.trim().split(/\s+/))
    .filter(Boolean);
  const isEmail = (part: string) => checkEmailValidity(part);
  return {
    emails: [...new Set([...emails, ...parts.filter(isEmail).map((email) => email.toLowerCase())])],
    draft: parts.filter((part) => !isEmail(part)).join(", "),
  };
};
