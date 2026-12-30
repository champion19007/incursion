/**
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { action, computed, makeObservable, observable } from "mobx";
import { AgentChat } from "./agent-chat";

/** Work handed to the agent from another page. `code`: it needs the person's GitHub token. */
export type TTask = { title: string; message: string; code?: boolean };

/** A person's chats with the agent in one workspace. They outlive the page, and end with the browser tab. */
export class Workbench {
  chats: AgentChat[] = [];
  open: AgentChat | null = null;
  /** Handed over but not started: the page starts it, once there is a key for it. */
  task: TTask | null = null;

  constructor(private readonly workspaceSlug: string) {
    makeObservable(this, {
      chats: observable.shallow,
      open: observable.ref,
      task: observable.ref,
      waiting: computed,
      add: action,
      remove: action,
      show: action,
      hand: action,
    });
  }

  /** How many chats have a change for the person to approve. */
  get waiting() {
    return this.chats.filter((chat) => chat.status === "waiting").length;
  }

  add(title: string, company: string) {
    const chat = new AgentChat(this.workspaceSlug, title.slice(0, 200), company);
    this.chats.unshift(chat);
    this.open = chat;
    return chat;
  }

  remove(chat: AgentChat) {
    chat.stop();
    this.chats = this.chats.filter((one) => one !== chat);
    if (this.open === chat) this.open = null;
  }

  show(chat: AgentChat | null) {
    this.open = chat;
  }

  hand(task: TTask | null) {
    this.task = task;
    if (task) this.open = null;
  }
}

const benches = new Map<string, Workbench>();

/** This person's agent chats in a workspace, kept while they move between pages. */
export const workbenchFor = (workspaceSlug: string, userId: string) => {
  const key = `${workspaceSlug}:${userId}`;
  const bench = benches.get(key) ?? new Workbench(workspaceSlug);
  benches.set(key, bench);
  return bench;
};
