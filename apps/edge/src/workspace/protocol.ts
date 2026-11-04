// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// WebSocket messages between a browser and its workspace Durable Object (JSON text frames).
// Phase 2 adds operation messages ({id, clientId, type, entity, entityId, fields, ts}).

export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 256 * 1024;
/** Sent by the client; answered by the runtime without waking the Durable Object. */
export const PING = '{"type":"ping"}';
export const PONG = '{"type":"pong"}';

export type TClientMessage = { type: "hello"; clientId: string; lastSeq?: number } | { type: "ping" };

export type TPresence = { userId: string; clientId: string };

export type TServerMessage =
  | {
      type: "welcome";
      protocol: number;
      schemaVersion: number;
      seq: number;
      userId: string;
      role: number;
      presence: TPresence[];
    }
  | { type: "presence"; event: "join" | "leave"; userId: string; clientId: string }
  | { type: "role"; role: number }
  | { type: "error"; code: string }
  | { type: "pong" };

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Parses and validates a client frame. Never trust its contents beyond this shape check. */
export const parseClientMessage = (raw: string | ArrayBuffer): TClientMessage | null => {
  if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const message = value as Record<string, unknown>;
  if (message.type === "ping") return { type: "ping" };
  if (message.type === "hello" && typeof message.clientId === "string" && CLIENT_ID.test(message.clientId)) {
    const lastSeq = message.lastSeq;
    return typeof lastSeq === "number" && Number.isInteger(lastSeq) && lastSeq >= 0
      ? { type: "hello", clientId: message.clientId, lastSeq }
      : { type: "hello", clientId: message.clientId };
  }
  return null;
};
