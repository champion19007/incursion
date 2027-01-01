#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Incursion contributors

import * as readline from "node:readline";
import { IncursionMcpClient } from "./client";

const baseUrl = process.env.INCURSION_URL || "http://127.0.0.1:8787";
const apiToken = process.env.INCURSION_API_TOKEN || "";

if (!apiToken) {
  process.stderr.write(
    "Error: INCURSION_API_TOKEN environment variable is required.\n" +
      "Example: INCURSION_API_TOKEN=qq_... incursion-mcp\n"
  );
  process.exit(1);
}

const client = new IncursionMcpClient({ baseUrl, apiToken });

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  try {
    const rpc = JSON.parse(trimmed);
    const result = await client.forwardRpc(rpc);
    if (result !== null && result !== undefined) {
      process.stdout.write(JSON.stringify(result) + "\n");
    }
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: `Parse error: ${msg}` },
      }) + "\n"
    );
  }
});
