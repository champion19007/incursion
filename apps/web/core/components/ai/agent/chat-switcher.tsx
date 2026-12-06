// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors
// oxlint-disable oxc/no-map-spread -- React state is copied, never changed in place

import { useState } from "react";
import { Popover } from "@headlessui/react";
import { ChevronDown, MessageSquare, Pencil, Trash2 } from "lucide-react";
import { cn } from "@plane/utils";
import { ANY_PROJECT, formatAge, type TSavedChat } from "./chats";

type TProjectName = { id: string; name: string };

/** One saved chat in the list: open it, rename it in place, or delete it. */
function ChatRow({
  chat,
  active,
  onOpen,
  onRename,
  onDelete,
}: {
  chat: TSavedChat;
  active: boolean;
  onOpen: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(chat.title);

  if (renaming) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRename(title);
          setRenaming(false);
        }}
        className="flex items-center gap-1 px-2 py-1"
      >
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the person just chose Rename
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => setRenaming(false)}
          aria-label="Chat name"
          className="h-7 flex-1 rounded-md border border-accent-strong bg-surface-1 px-2 text-12 text-primary outline-none"
        />
      </form>
    );
  }

  return (
    <div
      className={cn(
        "group flex items-center gap-1 rounded-md px-2 py-1.5 text-12",
        active ? "bg-layer-transparent-active text-primary" : "text-secondary hover:bg-layer-transparent-hover"
      )}
    >
      <Popover.Button
        as="button"
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="truncate">{chat.title}</span>
        <span className="ml-auto shrink-0 text-11 text-tertiary">{formatAge(chat.updatedAt)}</span>
      </Popover.Button>
      <button
        type="button"
        aria-label={`Rename ${chat.title}`}
        onClick={() => {
          setTitle(chat.title);
          setRenaming(true);
        }}
        className="rounded-sm p-1 text-tertiary opacity-0 group-hover:opacity-100 hover:text-primary focus:opacity-100"
      >
        <Pencil className="size-3" />
      </button>
      <button
        type="button"
        aria-label={`Delete ${chat.title}`}
        onClick={onDelete}
        className="rounded-sm p-1 text-tertiary opacity-0 group-hover:opacity-100 hover:text-danger-primary focus:opacity-100"
      >
        <Trash2 className="size-3" />
      </button>
    </div>
  );
}

/** The current chat's name; opens the list of saved chats, grouped by project. */
export function ChatSwitcher({
  chats,
  activeChat,
  projects,
  onOpen,
  onRename,
  onDelete,
}: {
  chats: TSavedChat[];
  activeChat?: TSavedChat;
  projects: TProjectName[];
  onOpen: (chat: TSavedChat) => void;
  onRename: (chatId: string, title: string) => void;
  onDelete: (chatId: string) => void;
}) {
  // Only groups that have chats: "Any project" first, then each project in sidebar order.
  const groups = [{ id: ANY_PROJECT, name: "Any project" }, ...projects]
    .map((group) => ({ ...group, chats: chats.filter((chat) => (chat.projectScopeId || ANY_PROJECT) === group.id) }))
    .filter((group) => group.chats.length > 0);

  return (
    <Popover className="relative">
      <Popover.Button className="flex h-8 max-w-[280px] items-center gap-1.5 rounded-md border border-subtle bg-surface-1 px-2.5 text-13 text-primary hover:bg-layer-transparent-hover">
        <MessageSquare className="size-3.5 shrink-0 text-tertiary" aria-hidden="true" />
        <span className="truncate">{activeChat?.title ?? "New chat"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-tertiary" aria-hidden="true" />
      </Popover.Button>
      <Popover.Panel className="absolute top-10 left-0 z-30 max-h-[420px] w-80 overflow-y-auto rounded-lg border border-subtle bg-surface-1 p-1.5 shadow-raised-200">
        {groups.map((group) => (
          <div key={group.id} className="mb-1.5 last:mb-0">
            <p className="px-2 py-1 text-11 font-semibold text-tertiary">{group.name}</p>
            {group.chats.map((chat) => (
              <ChatRow
                key={chat.id}
                chat={chat}
                active={chat.id === activeChat?.id}
                onOpen={() => onOpen(chat)}
                onRename={(title) => onRename(chat.id, title)}
                onDelete={() => onDelete(chat.id)}
              />
            ))}
          </div>
        ))}
      </Popover.Panel>
    </Popover>
  );
}
