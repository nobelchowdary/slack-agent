import { withRetry } from "../utils/retry.js";

let requestId = 0;

export interface McpClientOptions {
  url: string;
  token: string;
}

/**
 * Minimal outbound MCP (JSON-RPC 2.0 over Streamable HTTP) client. Used to
 * connect to Slack's own MCP server (`SLACK_MCP_URL`) for enhanced search
 * and to any other MCP-speaking tool. This is what was missing before —
 * Notion sync went through the raw SDK instead of MCP; that path still
 * exists as a fallback (see integrations/notion.ts) but this client is now
 * the primary route for anything that speaks MCP.
 */
export class McpClient {
  constructor(private opts: McpClientOptions) {}

  async call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = ++requestId;
    const response = await withRetry(
      () =>
        fetch(this.opts.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.opts.token}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        }),
      { label: `mcp.call:${method}` },
    );

    if (!response.ok) {
      throw new Error(`MCP call ${method} failed: ${response.status} ${await response.text()}`);
    }
    const json = (await response.json()) as { result?: T; error?: { code: number; message: string } };
    if (json.error) {
      throw new Error(`MCP error ${json.error.code}: ${json.error.message}`);
    }
    return json.result as T;
  }

  async listTools() {
    return this.call<{ tools: { name: string; description: string }[] }>("tools/list");
  }

  async callTool<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await this.call<{ content: { type: string; json?: T; text?: string }[] }>("tools/call", {
      name,
      arguments: args,
    });
    const jsonBlock = result.content.find((c) => c.json !== undefined);
    return (jsonBlock?.json ?? result.content[0]) as T;
  }
}

/** Client bound to Slack's own MCP server for enhanced cross-workspace/tool search. */
export function createSlackMcpClient(userToken: string, url: string) {
  return new McpClient({ url, token: userToken });
}
