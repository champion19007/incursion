// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

// The live docs socket speaks the Hocuspocus 2 wire format, because that is what Plane's editor
// (@hocuspocus/provider) sends. Every message is: document name (varString), message type
// (varUint), then a payload. Sync payloads are y-protocols sync messages. Only the encoding is
// here; the workspace object decides who may read and write.

export const MSG = {
  SYNC: 0,
  AWARENESS: 1,
  AUTH: 2,
  QUERY_AWARENESS: 3,
  SYNC_REPLY: 4,
  STATELESS: 5,
  CLOSE: 7,
  SYNC_STATUS: 8,
} as const;
export const SYNC = { STEP1: 0, STEP2: 1, UPDATE: 2 } as const;
export const AUTH = { TOKEN: 0, PERMISSION_DENIED: 1, AUTHENTICATED: 2 } as const;

const text = new TextEncoder();
const utf8 = new TextDecoder();

/** Reads lib0-encoded values from a message. Throws on truncated input. */
export class Reader {
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {}

  uint(): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      if (this.pos >= this.bytes.length) throw new Error("truncated");
      const byte = this.bytes[this.pos++]!;
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
      shift += 7;
      if (shift > 49) throw new Error("varint too long");
    }
  }

  bytesField(): Uint8Array {
    const length = this.uint();
    if (this.pos + length > this.bytes.length) throw new Error("truncated");
    const out = this.bytes.subarray(this.pos, this.pos + length);
    this.pos += length;
    return out;
  }

  string(): string {
    return utf8.decode(this.bytesField());
  }
}

/** Builds a message from lib0-encoded parts. */
export const encode = (...parts: (number | string | Uint8Array)[]): Uint8Array => {
  const chunks: number[] = [];
  const uint = (n: number) => {
    let value = n;
    while (value > 0x7f) {
      chunks.push(0x80 | (value & 0x7f));
      value = Math.floor(value / 128);
    }
    chunks.push(value);
  };
  const field = (bytes: Uint8Array) => {
    uint(bytes.length);
    for (const byte of bytes) chunks.push(byte);
  };
  for (const part of parts) {
    if (typeof part === "number") uint(part);
    else field(typeof part === "string" ? text.encode(part) : part);
  }
  return Uint8Array.from(chunks);
};
