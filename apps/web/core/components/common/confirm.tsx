// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useEffect, useState } from "react";
import { AlertModalCore } from "@incursion/ui";

type TQuestion = {
  title: string;
  content: string;
  /** What the button that goes ahead says, for example "Delete". */
  action: string;
};

let show: ((question: TQuestion, answer: (yes: boolean) => void) => void) | undefined;

/** Asks before something that cannot be undone: `if (!(await askFirst({ ... }))) return;` */
export const askFirst = (question: TQuestion) =>
  new Promise<boolean>((resolve) => {
    if (show) show(question, resolve);
    else resolve(false);
  });

/** Draws the question askFirst asks. Mounted once, around the whole app. */
export function ConfirmHost() {
  const [asked, setAsked] = useState<(TQuestion & { answer: (yes: boolean) => void }) | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    show = (question, answer) => {
      setAsked({ ...question, answer });
      setIsOpen(true);
    };
    return () => {
      show = undefined;
    };
  }, []);

  if (!asked) return null;
  const close = (yes: boolean) => {
    // The words stay while the dialog fades out.
    setIsOpen(false);
    asked.answer(yes);
  };
  return (
    <AlertModalCore
      isOpen={isOpen}
      handleClose={() => close(false)}
      handleSubmit={() => close(true)}
      isSubmitting={false}
      title={asked.title}
      content={asked.content}
      primaryButtonText={{ default: asked.action, loading: asked.action }}
    />
  );
}
