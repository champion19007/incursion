/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@incursion/propel/button";
import { TOAST_TYPE, setToast } from "@incursion/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";

export type TFeedbackKind = "bug" | "idea" | "question" | "other";

const OPEN_EVENT = "qwertyqas:open-feedback";
const KINDS: { value: TFeedbackKind; label: string }[] = [
  { value: "bug", label: "Something is broken" },
  { value: "idea", label: "An idea or request" },
  { value: "question", label: "A question" },
  { value: "other", label: "Something else" },
];

/** Opens the feedback form from anywhere (help menu, Ctrl+K). */
export const openFeedback = (kind: TFeedbackKind = "bug") => {
  window.dispatchEvent(new CustomEvent<TFeedbackKind>(OPEN_EVENT, { detail: kind }));
};

/** Help > Send feedback: goes to the instance admins (apps/edge index.ts /api/feedback). */
export function FeedbackModal() {
  const { workspaceSlug } = useParams();
  const [isOpen, setIsOpen] = useState(false);
  const [kind, setKind] = useState<TFeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const open = (event: Event) => {
      setKind((event as CustomEvent<TFeedbackKind>).detail ?? "bug");
      setIsOpen(true);
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  const close = () => {
    setIsOpen(false);
    setMessage("");
  };

  const send = async () => {
    setSending(true);
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind,
          message,
          page: window.location.pathname,
          workspaceSlug: workspaceSlug?.toString() ?? "",
        }),
      });
      if (response.status === 429) throw new Error("You have sent a lot of feedback today. Please try again tomorrow.");
      if (!response.ok) throw new Error("Please try again.");
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Thank you", message: "Your feedback was sent." });
      close();
    } catch (error) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Could not send feedback", message: (error as Error).message });
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={close} position={EModalPosition.TOP} width={EModalWidth.XL}>
      <div className="flex flex-col gap-3 p-5">
        <h3 className="text-16 font-medium">Send feedback</h3>
        <p className="text-13 text-secondary">
          Tell us what is broken, confusing or missing. The page you are on is sent with it.
        </p>
        <select
          aria-label="Kind of feedback"
          value={kind}
          onChange={(e) => setKind(e.target.value as TFeedbackKind)}
          className="rounded-sm border border-subtle bg-surface-1 px-2 py-1.5 text-13 text-primary"
        >
          {KINDS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <textarea
          aria-label="Your feedback"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={5000}
          rows={6}
          placeholder="What happened, and what did you expect?"
          className="rounded-sm border border-subtle bg-surface-1 px-2 py-1.5 text-13 text-primary placeholder:text-placeholder"
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void send()} loading={sending} disabled={!message.trim()}>
            Send
          </Button>
        </div>
      </div>
    </ModalCore>
  );
}
