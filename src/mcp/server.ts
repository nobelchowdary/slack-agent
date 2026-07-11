import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { config } from "../utils/config.js";
import { authenticate, McpAuthError } from "./auth.js";
import { callTool, toolDefinitions, McpToolError } from "./tools.js";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

function rpcError(id: JsonRpcRequest["id"], code: number, message: string) {
  return { jsonrpc: "2.0" as const, id, error: { code, message } };
}

function rpcResult(id: JsonRpcRequest["id"], result: unknown) {
  return { jsonrpc: "2.0" as const, id, result };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function handleRpc(req: IncomingMessage, res: ServerResponse) {
  let auth;
  try {
    auth = authenticate(req.headers);
  } catch (err) {
    if (err instanceof McpAuthError) {
      return sendJson(res, err.status, rpcError(null, -32001, err.message));
    }
    return sendJson(res, 500, rpcError(null, -32000, "internal auth error"));
  }

  let body: JsonRpcRequest;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return sendJson(res, 400, rpcError(null, -32700, "parse error"));
  }

  if (body.jsonrpc !== "2.0" || !body.method) {
    return sendJson(res, 400, rpcError(body.id ?? null, -32600, "invalid request"));
  }

  try {
    switch (body.method) {
      case "initialize":
        return sendJson(
          res,
          200,
          rpcResult(body.id, {
            protocolVersion: "2025-03-26",
            serverInfo: { name: "decisioniq", version: "0.1.0" },
            capabilities: { tools: {} },
          }),
        );
      case "tools/list":
        return sendJson(res, 200, rpcResult(body.id, { tools: toolDefinitions }));
      case "tools/call": {
        const { name, arguments: args } = (body.params ?? {}) as { name: string; arguments?: Record<string, unknown> };
        const result = await callTool(name, args ?? {}, { teamId: auth.teamId });
        return sendJson(res, 200, rpcResult(body.id, { content: [{ type: "json", json: result }] }));
      }
      default:
        return sendJson(res, 404, rpcError(body.id, -32601, `method not found: ${body.method}`));
    }
  } catch (err) {
    if (err instanceof McpToolError) {
      return sendJson(res, 200, rpcError(body.id, err.code, err.message));
    }
    console.error("[mcp] tool call failed", err);
    return sendJson(res, 200, rpcError(body.id, -32000, "internal error"));
  }
}

/**
 * Inbound MCP server (JSON-RPC 2.0 over Streamable HTTP), so other AI tools
 * (Claude, Cursor, etc.) can query this team's decision history. Every
 * request is authenticated — see mcp/auth.ts.
 */
export function startMcpServer() {
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/healthz") {
      return sendJson(res, 200, { ok: true });
    }
    if (req.method !== "POST" || req.url !== "/mcp") {
      return sendJson(res, 404, { error: "not found" });
    }
    handleRpc(req, res).catch((err) => {
      console.error("[mcp] unhandled error", err);
      sendJson(res, 500, rpcError(null, -32000, "internal error"));
    });
  });

  server.listen(config.mcp.port, () => {
    console.log(`[mcp] DecisionIQ MCP server listening on :${config.mcp.port}/mcp (auth mode: ${config.mcp.authMode})`);
  });

  return server;
}
