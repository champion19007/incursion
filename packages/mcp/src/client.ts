// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (c) 2026-present Qwertyqas contributors

export interface TMcpClientConfig {
  baseUrl: string;
  apiToken: string;
}

export class QwertyqasMcpClient {
  constructor(private config: TMcpClientConfig) {}

  async forwardRpc(rpcMessage: unknown): Promise<unknown> {
    const url = `${this.config.baseUrl.replace(/\/+$/, "")}/api/v1/mcp`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.config.apiToken}`,
      },
      body: JSON.stringify(rpcMessage),
    });

    if (!response.ok) {
      const errText = await response.text();
      return {
        jsonrpc: "2.0",
        id: (rpcMessage as { id?: unknown })?.id ?? null,
        error: {
          code: -32000,
          message: `Server returned HTTP ${response.status}: ${errText}`,
        },
      };
    }

    return response.json();
  }
}
