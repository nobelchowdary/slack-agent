import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

async function freshAuthModule() {
  vi.resetModules();
  return import("../../src/mcp/auth.js");
}

describe("MCP inbound auth", () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("rejects requests with no Authorization header", async () => {
    process.env.MCP_SERVER_TOKENS = "secret-token";
    const { authenticate, McpAuthError } = await freshAuthModule();
    expect(() => authenticate({})).toThrow(McpAuthError);
  });

  it("rejects a bearer token that isn't in MCP_SERVER_TOKENS (this was previously wide open)", async () => {
    process.env.MCP_SERVER_TOKENS = "secret-token";
    const { authenticate, McpAuthError } = await freshAuthModule();
    expect(() =>
      authenticate({ authorization: "Bearer not-the-right-token", "x-slack-team-id": "T123" }),
    ).toThrow(McpAuthError);
  });

  it("accepts a configured bearer token with a team id header", async () => {
    process.env.MCP_SERVER_TOKENS = "secret-token";
    const { authenticate } = await freshAuthModule();
    const ctx = authenticate({ authorization: "Bearer secret-token", "x-slack-team-id": "T123" });
    expect(ctx.teamId).toBe("T123");
  });

  it("refuses everything if no tokens are configured at all, rather than defaulting open", async () => {
    process.env.MCP_SERVER_TOKENS = "";
    const { authenticate, McpAuthError } = await freshAuthModule();
    expect(() => authenticate({ authorization: "Bearer anything" })).toThrow(McpAuthError);
  });

  it("in oauth2 mode, rejects an expired token", async () => {
    process.env.MCP_AUTH_MODE = "oauth2";
    const { authenticate, McpAuthError } = await freshAuthModule();
    const payload = Buffer.from(JSON.stringify({ team_id: "T1", exp: Math.floor(Date.now() / 1000) - 60 })).toString("base64url");
    const token = `header.${payload}.sig`;
    expect(() => authenticate({ authorization: `Bearer ${token}` })).toThrow(McpAuthError);
  });

  it("in oauth2 mode, accepts a well-formed unexpired token with team_id", async () => {
    process.env.MCP_AUTH_MODE = "oauth2";
    const { authenticate } = await freshAuthModule();
    const payload = Buffer.from(JSON.stringify({ team_id: "T1", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
    const token = `header.${payload}.sig`;
    const ctx = authenticate({ authorization: `Bearer ${token}` });
    expect(ctx.teamId).toBe("T1");
  });
});
