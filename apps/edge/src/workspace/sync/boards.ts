// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Checks for boards and their cards, from Django's app/serializers/board.py:
// - a board's fields: at most 20, each with a unique id, a name, a type, and options for selects;
// - changing them keeps every existing field, its type and its options, so card data stays valid;
// - a card's values must fit the board's fields.

import type { TBoardField } from "@plane/edge-sync";
import { InvalidField, type TParser } from "./validate";

const TYPES = ["text", "number", "date", "select", "checkbox"] as const;
const FIELD_ID = /^[a-z][a-z0-9_]{0,39}$/;

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

/** A board's field list, stored as JSON text. */
export const boardFields: TParser = (value, field) => {
  const bad = (reason: string) => new InvalidField(field, reason);
  if (!Array.isArray(value) || value.length > 20) throw bad("must be a list of at most 20 fields");
  const ids = new Set<string>();
  const out: TBoardField[] = value.map((raw: unknown) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (typeof item.id !== "string" || !FIELD_ID.test(item.id)) throw bad("each field needs an id like due_date");
    if (ids.has(item.id)) throw bad("field ids must be unique");
    ids.add(item.id);
    if (!isText(item.name, 80)) throw bad("each field needs a name of up to 80 characters");
    if (!TYPES.includes(item.type as (typeof TYPES)[number])) throw bad(`type must be one of ${TYPES.join(", ")}`);
    const options = item.options ?? [];
    if (!Array.isArray(options) || options.length > 30 || !options.every((o) => isText(o, 80))) {
      throw bad("options must be at most 30 names of up to 80 characters");
    }
    if (item.type === "select") {
      if (options.length === 0 || new Set(options).size !== options.length) {
        throw bad("select fields need 1-30 unique options");
      }
      return { id: item.id, name: item.name, type: "select", options: options as string[] };
    }
    if (options.length > 0) throw bad("only select fields can have options");
    return { id: item.id, name: item.name, type: item.type as TBoardField["type"] };
  });
  return JSON.stringify(out);
};

/** Existing fields stay, with their type and options: fields and options may only be added. */
export const checkFieldsKept = (before: TBoardField[], after: TBoardField[]) => {
  const next = new Map(after.map((f) => [f.id, f]));
  for (const old of before) {
    const now = next.get(old.id);
    const options = new Set(now?.options ?? []);
    if (!now || now.type !== old.type || !(old.options ?? []).every((o) => options.has(o))) {
      throw new InvalidField("fields", "keep existing fields, types and options; you may add or rename");
    }
  }
};

const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/**
 * A card's values, checked against the board's fields. Empty values (null, "") are dropped, so
 * sending one clears that value. Returns JSON text.
 */
export const cardProperties = (fields: TBoardField[], value: unknown) => {
  const bad = (reason: string) => new InvalidField("properties", reason);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad("must be an object");
  const byId = new Map(fields.map((f) => [f.id, f]));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const field = byId.get(key);
    if (!field) throw bad("one or more fields do not belong to this board");
    if (item === null || item === "") continue;
    const valid =
      field.type === "text"
        ? typeof item === "string" && item.length <= 2000
        : field.type === "number"
          ? typeof item === "number" && Number.isFinite(item) && Math.abs(item) <= 1e12
          : field.type === "date"
            ? isDay(item)
            : field.type === "select"
              ? typeof item === "string" && (field.options ?? []).includes(item)
              : typeof item === "boolean";
    if (!valid) throw bad(`choose a valid ${field.type} value for ${field.name}`);
    out[key] = item;
  }
  return JSON.stringify(out);
};
