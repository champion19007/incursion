// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// WebSocket messages between a browser and its workspace Durable Object (JSON text frames).
// The operation format itself is in sync/types.ts; docs/architecture.md describes the protocol.

import { ENTITIES, MAX_OPS_PER_BATCH, type TCommittedOp, type TEntity, type TOperation } from "./sync/types";
import { isId } from "./sync/validate";

export const PROTOCOL_VERSION = 2;
export const MAX_MESSAGE_BYTES = 256 * 1024;
/** Sent by the client; answered by the runtime without waking the Durable Object. */
export const PING = '{"type":"ping"}';
export const PONG = '{"type":"pong"}';

export type TClientMessage =
  /** schema: the client's CLIENT_SCHEMA_VERSION; absent from pages built before it was sent. */
  | { type: "hello"; clientId: string; lastSeq?: number; schema?: number }
  | { type: "ping" }
  | { type: "ops"; ops: TOperation[] };

export type TPresence = { userId: string; clientId: string };

export type TServerMessage =
  | {
      type: "welcome";
      protocol: number;
      schemaVersion: number;
      /** The server's current seq. */
      seq: number;
      /** How the client catches up: replayed "ops" messages then "caught_up", or a "snapshot" reload. */
      catchUp: "none" | "ops" | "snapshot";
      userId: string;
      role: number;
      presence: TPresence[];
    }
  | { type: "presence"; event: "join" | "leave"; userId: string; clientId: string }
  | { type: "role"; role: number }
  /** Committed operations: catch-up pages and live changes made by others. */
  | { type: "ops"; ops: TCommittedOp[] }
  | { type: "caught_up"; seq: number }
  /** The client's code is older than the server's: it stops and the page reloads. */
  | { type: "reload" }
  /** The sender's operation was committed (or was a duplicate); ops carries it plus any derived ones. */
  | { type: "ack"; opId: string; ops: TCommittedOp[]; duplicateOfSeq?: number }
  | { type: "reject"; opId: string; status: number; code: string; field?: string }
  /** The client's visible data changed shape: reload the snapshot (GET .../snapshot). */
  | { type: "resync"; seq: number }
  | { type: "error"; code: string }
  | { type: "pong" };

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const OP_TYPES = new Set(["create", "update", "delete"]);
const MAX_FIELDS_BYTES = 200 * 1024;

const parseOp = (value: unknown): TOperation | null => {
  if (!value || typeof value !== "object") return null;
  const op = value as Record<string, unknown>;
  const fields = op.fields;
  if (
    !isId(op.id) ||
    typeof op.clientId !== "string" ||
    !OP_TYPES.has(op.type as string) ||
    !ENTITIES.includes(op.entity as TEntity) ||
    !isId(op.entityId) ||
    !fields ||
    typeof fields !== "object" ||
    Array.isArray(fields) ||
    typeof op.ts !== "number" ||
    !Number.isFinite(op.ts) ||
    JSON.stringify(fields).length > MAX_FIELDS_BYTES
  ) {
    return null;
  }
  return {
    id: op.id,
    clientId: op.clientId,
    type: op.type as TOperation["type"],
    entity: op.entity as TEntity,
    entityId: op.entityId,
    fields: fields as Record<string, unknown>,
    ts: op.ts,
    ...(Number.isSafeInteger(op.baseSeq) ? { baseSeq: op.baseSeq as number } : {}),
  };
};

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
    const hello: TClientMessage = { type: "hello", clientId: message.clientId };
    const { lastSeq, schema } = message;
    if (typeof lastSeq === "number" && Number.isInteger(lastSeq) && lastSeq >= 0) hello.lastSeq = lastSeq;
    if (typeof schema === "number" && Number.isInteger(schema) && schema > 0) hello.schema = schema;
    return hello;
  }
  if (
    message.type === "ops" &&
    Array.isArray(message.ops) &&
    message.ops.length > 0 &&
    message.ops.length <= MAX_OPS_PER_BATCH
  ) {
    const ops = message.ops.map(parseOp);
    return ops.every((op) => op !== null) ? { type: "ops", ops: ops as TOperation[] } : null;
  }
  return null;
};
