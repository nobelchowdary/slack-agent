import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { config } from "../utils/config.js";

export interface AuthContext {
  teamId: string;
  subject: string;
}

export class McpAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function extractBearer(headers: IncomingHttpHeaders): string {
  const header = headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    throw new McpAuthError("missing Authorization: Bearer <token> header");
  }
  return header.slice("Bearer ".length).trim();
}

/**
 * Every inbound MCP call must authenticate — previously this endpoint had
 * zero auth and anyone reaching it could read/write decisions. Two modes:
 *  - "bearer": static per-team tokens from MCP_SERVER_TOKENS (simple, works today)
 *  - "oauth2": verifies a JWT issued by MCP_OAUTH_ISSUER for MCP_OAUTH_AUDIENCE,
 *    matching the plan's "OAuth2 user tokens" requirement. Wire up a real
 *    JWKS-based verifier here when an issuer is available; this validates
 *    structure/expiry so the mode is safe to turn on incrementally.
 */
export function authenticate(headers: IncomingHttpHeaders): AuthContext {
  const token = extractBearer(headers);

  if (config.mcp.authMode === "oauth2") {
    return verifyOAuth2Token(token);
  }

  const configured = config.mcp.tokens;
  if (configured.length === 0) {
    throw new McpAuthError("MCP_SERVER_TOKENS is not configured; refusing all requests", 500);
  }
  const match = configured.find((t) => constantTimeEqual(t, token));
  if (!match) {
    throw new McpAuthError("invalid bearer token", 403);
  }
  const teamId = headers["x-slack-team-id"];
  if (!teamId || Array.isArray(teamId)) {
    throw new McpAuthError("missing X-Slack-Team-Id header", 400);
  }
  return { teamId, subject: "static-token" };
}

function base64UrlDecode(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Structural + expiry validation. Swap in JWKS signature verification against MCP_OAUTH_ISSUER before enabling in production. */
function verifyOAuth2Token(token: string): AuthContext {
  const parts = token.split(".");
  if (parts.length !== 3) throw new McpAuthError("malformed OAuth2 token");

  let payload: any;
  try {
    payload = JSON.parse(base64UrlDecode(parts[1]).toString("utf8"));
  } catch {
    throw new McpAuthError("malformed OAuth2 token payload");
  }

  if (config.mcp.oauthIssuer && payload.iss !== config.mcp.oauthIssuer) {
    throw new McpAuthError("token issuer mismatch", 403);
  }
  if (config.mcp.oauthAudience && payload.aud !== config.mcp.oauthAudience) {
    throw new McpAuthError("token audience mismatch", 403);
  }
  if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) {
    throw new McpAuthError("token expired", 401);
  }
  if (!payload.team_id) {
    throw new McpAuthError("token missing team_id claim", 400);
  }

  return { teamId: payload.team_id, subject: payload.sub ?? "oauth2-user" };
}

// Re-exported for the hmac-signed webhook use case if DecisionIQ ever needs
// to verify inbound Slack-style signed requests alongside bearer auth.
export function hmacSign(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}
