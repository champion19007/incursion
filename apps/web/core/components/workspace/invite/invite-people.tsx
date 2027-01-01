// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import { useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Dialog } from "@headlessui/react";
import { Check, Copy, TriangleAlert, X } from "lucide-react";
import { EUserPermissions, ROLE } from "@incursion/constants";
import { Button } from "@incursion/propel/button";
import type { TUserPermissions } from "@incursion/types";
import { EModalPosition, EModalWidth, ModalCore } from "@incursion/ui";
import { cn, copyTextToClipboard } from "@incursion/utils";
import { ChoiceList } from "@/components/common/choice-list";
import { useMember } from "@/hooks/store/use-member";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { NO_EMAILS, takeDraft, type TEmailList } from "@/lib/email-list";
import { EmailsInput } from "./emails-input";
import { invitePeople, type TInvited } from "./send";

// What each role may do here: apps/edge/src/workspace/permissions.ts.
const ROLES = [
  {
    key: EUserPermissions.MEMBER,
    title: ROLE[EUserPermissions.MEMBER],
    about: "Creates projects, joins open ones and works in them.",
  },
  {
    key: EUserPermissions.GUEST,
    title: ROLE[EUserPermissions.GUEST],
    about: "Works only in the projects you add them to. No file uploads.",
  },
  {
    key: EUserPermissions.ADMIN,
    title: ROLE[EUserPermissions.ADMIN],
    about: "Everything a member can do, plus people and settings.",
  },
];

/** Invites people from the current workspace and says how each one went. */
export const useInvitePeople = () => {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const {
    workspace: { inviteMembersToWorkspace, workspaceMemberInvitations },
  } = useMember();
  return (emails: string[], role: TUserPermissions = EUserPermissions.MEMBER) =>
    invitePeople(emails, role, {
      invite: (data) => inviteMembersToWorkspace(slug, data),
      waiting: () => workspaceMemberInvitations[slug] ?? [],
    });
};

const outcome = ({ problem, link, isEmailed }: TInvited) => {
  if (problem) return problem;
  if (!link) return "Has an account, so they are in the workspace now.";
  return isEmailed ? "Invitation emailed." : "The email could not be sent. Send them their link yourself.";
};

/** One person's result, with their own link to join while they still have to. */
export function InvitedPerson({ invited }: { invited: TInvited }) {
  const [isCopied, setIsCopied] = useState(false);
  const { email, link, isEmailed, problem } = invited;
  const needsYou = Boolean(problem) || (Boolean(link) && !isEmailed);
  const Icon = needsYou ? TriangleAlert : Check;
  return (
    <li className="flex items-center gap-3 py-3">
      <Icon className={cn("size-4 shrink-0", needsYou ? "text-warning-primary" : "text-success-primary")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-14 font-medium text-primary">{email}</span>
        <span className="block text-12 leading-5 text-secondary">{outcome(invited)}</span>
      </span>
      {link && (
        <Button
          variant={needsYou ? "primary" : "secondary"}
          size="lg"
          prependIcon={isCopied ? <Check /> : <Copy />}
          onClick={() =>
            void copyTextToClipboard(new URL(link, window.location.origin).href).then(() => setIsCopied(true))
          }
        >
          {isCopied ? "Copied" : "Copy link"}
        </Button>
      )}
    </li>
  );
}

const InvitePeople = observer(function InvitePeople({ onClose }: { onClose: () => void }) {
  const { workspaceSlug } = useParams();
  const { currentWorkspace } = useWorkspace();
  const invite = useInvitePeople();
  const [people, setPeople] = useState<TEmailList>(NO_EMAILS);
  const [role, setRole] = useState<TUserPermissions>(EUserPermissions.MEMBER);
  const [isSending, setIsSending] = useState(false);
  const [results, setResults] = useState<TInvited[]>([]);

  const send = async () => {
    const ready = takeDraft(people);
    setPeople(ready);
    if (ready.draft || ready.emails.length === 0) return;
    setIsSending(true);
    setResults(await invite(ready.emails, role));
    setIsSending(false);
  };

  const count = people.emails.length;
  const joined = results.filter(({ problem }) => !problem).length;
  const isDone = results.length > 0;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <header className="flex items-start gap-4 px-6 pt-6">
        <div className="min-w-0 flex-1">
          <Dialog.Title className="text-20 leading-7 font-semibold text-balance text-primary">
            {isDone
              ? joined === 0
                ? "Nobody was invited"
                : `${joined} ${joined === 1 ? "person" : "people"} invited`
              : `Invite people to ${currentWorkspace?.name ?? "your workspace"}`}
          </Dialog.Title>
          <p className="mt-1 text-14 leading-6 text-secondary">
            {isDone
              ? "You can find these again in Settings › Members."
              : "They get an email with a link to join. Anyone who already has an account joins straight away."}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="-mt-1 -mr-2 grid size-8 shrink-0 place-items-center rounded-md text-tertiary hover:bg-layer-1-hover hover:text-primary"
        >
          <X className="size-4" />
        </button>
      </header>

      {isDone ? (
        <ul className="mx-6 mt-4 max-h-80 divide-y divide-subtle overflow-y-auto border-y border-subtle">
          {results.map((invited) => (
            <InvitedPerson key={invited.email} invited={invited} />
          ))}
        </ul>
      ) : (
        <div className="space-y-6 px-6 pt-6">
          <EmailsInput
            label="Email addresses"
            hint="Type or paste as many as you like."
            value={people}
            onChange={setPeople}
            disabled={isSending}
          />
          <ChoiceList
            name="role"
            legend="What they can do"
            options={ROLES}
            value={role}
            onChange={setRole}
            disabled={isSending}
          />
        </div>
      )}

      <footer className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-subtle px-6 py-4">
        {isDone ? (
          <>
            <Button
              variant="secondary"
              size="xl"
              onClick={() => {
                // Refused addresses come back, to be corrected and sent again.
                setPeople({ emails: results.flatMap(({ email, problem }) => (problem ? [email] : [])), draft: "" });
                setResults([]);
              }}
            >
              Invite more
            </Button>
            <Button size="xl" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Link
              href={`/${workspaceSlug?.toString()}/settings/members/`}
              onClick={onClose}
              className="mr-auto text-13 text-secondary underline underline-offset-4 hover:text-primary"
            >
              See who is here
            </Link>
            <Button variant="secondary" size="xl" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="xl" loading={isSending} disabled={isSending || (count === 0 && !people.draft)}>
              {isSending ? "Inviting…" : count > 1 ? `Invite ${count} people` : "Send invitation"}
            </Button>
          </>
        )}
      </footer>
    </form>
  );
});

/** Opens from the account menu and Settings › Members. */
export function InvitePeopleModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <ModalCore isOpen={isOpen} handleClose={onClose} position={EModalPosition.TOP} width={EModalWidth.XL}>
      <InvitePeople onClose={onClose} />
    </ModalCore>
  );
}
