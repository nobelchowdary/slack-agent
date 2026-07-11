import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const config = {
  slackBotToken: process.env.SLACK_BOT_TOKEN ?? "",
  slackSigningSecret: process.env.SLACK_SIGNING_SECRET ?? "",
  slackAppToken: process.env.SLACK_APP_TOKEN ?? "",
  slackUserToken: process.env.SLACK_USER_TOKEN ?? "",

  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5",

  databaseUrl: process.env.DATABASE_URL ?? "postgres://decisioniq:decisioniq@localhost:5432/decisioniq",

  mcp: {
    port: Number(process.env.MCP_SERVER_PORT ?? 3300),
    tokens: (process.env.MCP_SERVER_TOKENS ?? "").split(",").map((t) => t.trim()).filter(Boolean),
    authMode: (process.env.MCP_AUTH_MODE ?? "bearer") as "bearer" | "oauth2",
    oauthIssuer: process.env.MCP_OAUTH_ISSUER ?? "",
    oauthAudience: process.env.MCP_OAUTH_AUDIENCE ?? "",
  },

  slackMcpUrl: process.env.SLACK_MCP_URL ?? "https://mcp.slack.com/mcp",

  notion: {
    apiKey: process.env.NOTION_API_KEY ?? "",
    databaseId: process.env.NOTION_DATABASE_ID ?? "",
  },
  linear: {
    apiKey: process.env.LINEAR_API_KEY ?? "",
  },
  jira: {
    baseUrl: process.env.JIRA_BASE_URL ?? "",
    email: process.env.JIRA_EMAIL ?? "",
    apiToken: process.env.JIRA_API_TOKEN ?? "",
  },
  github: {
    token: process.env.GITHUB_TOKEN ?? "",
    repo: process.env.GITHUB_REPO ?? "",
  },

  digestCron: process.env.DIGEST_CRON ?? "0 8 * * *",
  digestDefaultTimezone: process.env.DIGEST_DEFAULT_TIMEZONE ?? "UTC",

  proactiveThrottleMs: 30 * 60 * 1000,
  proactiveRelevanceThreshold: 0.8,
  detectionDebounceMs: 8_000,
};

export { required };
