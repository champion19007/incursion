// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// Transactional email. The production provider is not chosen yet (see docs/edge-rewrite.md);
// until then MAIL_MODE is "console" (local/preview: log the message), "capture" (tests: store it)
// or "disabled" (refuse to send).

export type TMail = { to: string; subject: string; text: string };

export type TMailer = (mail: TMail) => Promise<void>;

export class MailNotConfiguredError extends Error {
  constructor() {
    super("email delivery is not configured");
  }
}

export const createMailer = (mode: string | undefined, capture: (mail: TMail) => void): TMailer => {
  switch (mode) {
    case "console":
      return async (mail) => {
        console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`);
      };
    case "capture":
      return async (mail) => capture(mail);
    default:
      return async () => {
        throw new MailNotConfiguredError();
      };
  }
};
