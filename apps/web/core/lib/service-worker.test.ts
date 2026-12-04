// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

/** A promise the test settles by hand. */
const heldBack = () => {
  let settle: (() => void) | undefined;
  const promise = new Promise<void>((done) => {
    settle = done;
  });
  return { promise, release: () => settle?.() };
};

// Runs public/sw.js against a fake worker: its fetch handler, a Cache Storage whose writes can be
// held back, and a network that answers at once.
const loadWorker = (networkType = "text/javascript") => {
  const handlers: Record<string, (event: unknown) => void> = {};
  const stored = new Map<string, Response>();
  const gate = heldBack();
  const releasePut = gate.release;
  const putGate = gate.promise;
  const cache = {
    match: async (request: Request) => stored.get(request.url),
    put: async (request: Request, response: Response) => {
      await putGate;
      stored.set(request.url, response);
    },
    keys: async () => [...stored.keys()].map((url) => new Request(url)),
    delete: async (request: Request) => stored.delete(request.url),
  };
  const self = {
    location: { origin: "https://app.test" },
    addEventListener: (type: string, handler: (event: unknown) => void) => (handlers[type] = handler),
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined },
  };
  const caches = { open: async () => cache, match: async () => undefined };
  const fetchFn = async () => new Response("export {}", { headers: { "content-type": networkType } });
  const source = readFileSync(resolve(__dirname, "../../public/sw.js"), "utf8");
  // Run in its own context, as the browser runs a worker script.
  runInNewContext(source, { self, caches, fetch: fetchFn, URL, Response, Request, Promise });

  const request = (path: string) => {
    let answer: Promise<Response> | undefined;
    const background: Promise<unknown>[] = [];
    handlers.fetch({
      request: new Request(`https://app.test${path}`),
      respondWith: (promise: Promise<Response>) => (answer = promise),
      waitUntil: (promise: Promise<unknown>) => background.push(promise),
    });
    return { answer, background };
  };
  return { request, releasePut, stored };
};

describe("offline shell service worker", () => {
  it("answers a new build file before its cached copy is written", async () => {
    const worker = loadWorker();
    const { answer, background } = worker.request("/assets/app-abc123.js");
    // The cache write is still held back, yet the page already has its file.
    const response = await answer!;
    expect(response.ok).toBe(true);
    expect(worker.stored.size).toBe(0);
    expect(background).toHaveLength(1);
    worker.releasePut();
    await Promise.all(background);
    expect(worker.stored.has("https://app.test/assets/app-abc123.js")).toBe(true);
  });

  it("never keeps an HTML page (a missing file's fallback) as a build file", async () => {
    const worker = loadWorker("text/html");
    const { answer, background } = worker.request("/assets/gone-123.js");
    await answer!;
    expect(background).toHaveLength(0);
  });

  it("leaves API calls alone", () => {
    const worker = loadWorker();
    expect(worker.request("/api/workspaces").answer).toBeUndefined();
  });
});
