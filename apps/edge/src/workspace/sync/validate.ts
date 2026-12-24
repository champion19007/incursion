// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

// Small field validators. Each returns the normalised value or throws InvalidField.

export class InvalidField extends Error {
  constructor(
    readonly field: string,
    readonly reason: string
  ) {
    super(`${field}: ${reason}`);
  }
}

export type TParser = (value: unknown, field: string) => unknown;

export const text =
  (min: number, max: number): TParser =>
  (value, field) => {
    if (typeof value !== "string") throw new InvalidField(field, "must be text");
    const trimmed = value.trim();
    if (trimmed.length < min || trimmed.length > max) throw new InvalidField(field, `must be ${min}-${max} characters`);
    return trimmed;
  };

/**
 * Active content the editor never emits: a dangerous element (`<script>`, `<iframe>`, …), an inline
 * event handler (`<img onerror=…>`), or a script URL in an attribute (`<a href="javascript:…">`).
 * Handler/URL patterns require a real tag start (`<` then a letter) so prose like `5 < 10 and
 * online=yes` is not matched. A handler may also follow a slash or a closing quote (`<img/onerror=…>`). `[^>]*` cannot cross `>`, so the attribute must be in the same tag.
 */
const UNSAFE_HTML =
  /<\s*\/?\s*(?:script|style|iframe|object|embed|form|base|link|meta)\b|<[a-zA-Z][^>]*\son[a-z]+\s*=|<[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*?(?:\/|"[^"]*"|'[^']*')on[a-z]+\s*=|<[a-zA-Z][^>]*=\s*["']?\s*(?:javascript|vbscript):/i;

/**
 * Rich text from the editor. The editor schema sanitises on render, and every current render path
 * (read-only editor, stripped notifications, plain-text email) already neutralises active content;
 * this rejects it at the write boundary too, so a payload sent straight to the REST/MCP API — which
 * never passes through the editor — cannot be stored for some future renderer to execute. It only
 * ever rejects: input the editor does not produce, so legitimate content always passes, and anything
 * this misses is stored exactly as before (still render-safe), never cleaned in place.
 */
export const html =
  (max: number): TParser =>
  (value, field) => {
    if (typeof value !== "string") throw new InvalidField(field, "must be text");
    if (value.length > max) throw new InvalidField(field, `must be at most ${max} characters`);
    if (UNSAFE_HTML.test(value)) throw new InvalidField(field, "must not contain scripts or event handlers");
    return value;
  };

/** A web address. Only http and https: the value ends up in a link, so javascript: and data: are refused. */
export const webUrl: TParser = (value, field) => {
  if (typeof value !== "string" || value.trim().length > 2048) throw new InvalidField(field, "must be a web address");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new InvalidField(field, "must be a web address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new InvalidField(field, "must start with http or https");
  return url.toString();
};

export const color: TParser = (value, field) => {
  if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) throw new InvalidField(field, "must be #rrggbb");
  return value.toLowerCase();
};

export const oneOf =
  <T extends string | number>(...allowed: T[]): TParser =>
  (value, field) => {
    if (!allowed.includes(value as T)) throw new InvalidField(field, `must be one of ${allowed.join(", ")}`);
    return value;
  };

/** Booleans are stored as 0/1 (SQLite has no boolean type). */
export const flag: TParser = (value, field) => {
  if (value === true || value === 1) return 1;
  if (value === false || value === 0) return 0;
  throw new InvalidField(field, "must be true or false");
};

export const finite: TParser = (value, field) => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new InvalidField(field, "must be a number");
  return value;
};

/** A number from 0 to `max`, decimals allowed (points, for example). */
export const nonNegative =
  (max: number): TParser =>
  (value, field) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
      throw new InvalidField(field, `must be a number from 0 to ${max}`);
    }
    return value;
  };

export const integer =
  (min: number, max: number): TParser =>
  (value, field) => {
    if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
      throw new InvalidField(field, `must be a whole number from ${min} to ${max}`);
    }
    return value;
  };

/**
 * An exact decimal with up to `places` decimal places and at most `maxAbs` either way, stored as
 * text with the places filled in ("12.5" becomes "12.5000"), like Django's DecimalField. Numbers
 * are accepted too.
 */
export const decimal =
  (places: number, maxAbs: number, min = -maxAbs): TParser =>
  (value, field) => {
    const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
    const match = typeof raw === "string" ? /^(-?)(\d{1,15})(?:\.(\d+))?$/.exec(raw.trim()) : null;
    if (!match || (match[3] ?? "").length > places || Math.abs(Number(raw)) > maxAbs || Number(raw) < min) {
      throw new InvalidField(field, `must be a number from ${min} to ${maxAbs} with at most ${places} decimal places`);
    }
    const whole = match[2]!.replace(/^0+(?=\d)/, "");
    const fraction = (match[3] ?? "").padEnd(places, "0");
    const negative = match[1] === "-" && /[1-9]/.test(whole + fraction);
    return `${negative ? "-" : ""}${whole}${places > 0 ? `.${fraction}` : ""}`;
  };

const ID = /^[0-9a-zA-Z_-]{8,64}$/;
export const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

export const id: TParser = (value, field) => {
  if (!isId(value)) throw new InvalidField(field, "must be an id");
  return value;
};

export const nullable =
  (parser: TParser): TParser =>
  (value, field) =>
    value === null ? null : parser(value, field);

export const date: TParser = (value, field) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new InvalidField(field, "must be YYYY-MM-DD");
  }
  return value;
};

/** A list of ids, de-duplicated and stored as JSON text. */
export const idList =
  (max: number): TParser =>
  (value, field) => {
    if (!Array.isArray(value) || value.length > max || !value.every(isId)) {
      throw new InvalidField(field, `must be a list of at most ${max} ids`);
    }
    return JSON.stringify([...new Set(value as string[])]);
  };

/** An ISO 4217 style currency code, stored in capitals. */
export const currency: TParser = (value, field) => {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) {
    throw new InvalidField(field, "must be a three-letter currency code");
  }
  return value.toUpperCase();
};

export const identifier: TParser = (value, field) => {
  if (typeof value !== "string" || !/^[A-Z][A-Z0-9]{0,11}$/.test(value)) {
    throw new InvalidField(field, "must be 1-12 capital letters or digits, starting with a letter");
  }
  return value;
};

/** A JSON object (view filters, display settings, automation triggers), stored as JSON text. */
export const jsonObject =
  (maxChars: number): TParser =>
  (value, field) => {
    let obj = value;
    if (typeof value === "string") {
      try {
        obj = JSON.parse(value);
      } catch {
        throw new InvalidField(field, "must be valid JSON");
      }
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new InvalidField(field, "must be an object");
    const json = JSON.stringify(obj);
    if (json.length > maxChars) throw new InvalidField(field, `must be at most ${maxChars} characters`);
    return json;
  };

/** A JSON list (automation conditions, actions), stored as JSON text. */
export const jsonArray =
  (maxChars: number): TParser =>
  (value, field) => {
    let arr = value;
    if (typeof value === "string") {
      try {
        arr = JSON.parse(value);
      } catch {
        throw new InvalidField(field, "must be valid JSON");
      }
    }
    if (!Array.isArray(arr)) throw new InvalidField(field, "must be a list");
    const json = JSON.stringify(arr);
    if (json.length > maxChars) throw new InvalidField(field, `must be at most ${maxChars} characters`);
    return json;
  };

/**
 * A module's links: up to 50 of { id, title, url, created_by, created_at }, each address http(s).
 * Stored as JSON text, like id lists.
 */
export const linkList: TParser = (value, field) => {
  if (!Array.isArray(value) || value.length > 50) throw new InvalidField(field, "must be a list of at most 50 links");
  const links = value.map((entry: unknown) => {
    const link = (entry ?? {}) as Record<string, unknown>;
    const url = typeof link.url === "string" ? link.url.trim() : "";
    if (
      !isId(link.id) ||
      !/^https?:\/\/\S{1,1990}$/i.test(url) ||
      !isId(link.created_by) ||
      !Number.isFinite(link.created_at)
    )
      throw new InvalidField(field, "each link needs an id, an http(s) address, an author and a time");
    const title = typeof link.title === "string" ? link.title.trim().slice(0, 255) : "";
    return { id: link.id, title, url, created_by: link.created_by, created_at: link.created_at };
  });
  return JSON.stringify(links);
};

/** A wiki address: letters, digits, - and _, at most 255. */
export const slug: TParser = (value, field) => {
  if (typeof value !== "string" || !/^[-a-zA-Z0-9_]{1,255}$/.test(value)) {
    throw new InvalidField(field, "must be 1-255 letters, digits, - or _");
  }
  return value;
};

/** A private doc's sharing: { userId: "view" | "edit" }, for at most 50 people. */
export const shareMap: TParser = (value, field) => {
  const json = String(jsonObject(4_000)(value, field));
  const entries = Object.entries(JSON.parse(json) as Record<string, unknown>);
  if (entries.length > 50) throw new InvalidField(field, "must name at most 50 people");
  for (const [userId, access] of entries) {
    id(userId, field);
    if (access !== "view" && access !== "edit") throw new InvalidField(field, "access must be view or edit");
  }
  return json;
};
