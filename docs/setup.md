# Setup

## Local development

1. `cp .env.example .env` and fill in Slack + Anthropic credentials at minimum.
2. `docker compose up db` (Postgres + pgvector), or point `DATABASE_URL` at your own instance.
3. `npm install`
4. `npm run migrate` — applies `src/db/schema.sql` (idempotent, safe to re-run).
5. `npm run dev` — runs the Bolt app in socket mode, plus the inbound MCP server on `MCP_SERVER_PORT` (default 3300) and the digest scheduler.

## Slack app configuration

Use `manifest.json` to create the app (`slack manifest` / App Config UI → "create from manifest"). It declares:
- Bot scopes: `app_mentions:read`, `chat:write`, `im:history`, `im:read`, `im:write`, `channels:history`, `groups:history`, `search:read.public`, `search:read.private`, `assistant:write`, `commands`, etc.
- Events: `message.channels`, `message.groups`, `message.im`, `app_mention`, `assistant_thread_started`, `assistant_thread_context_changed`, `app_home_opened`.
- The `/decide` slash command and the Agent Builder assistant view with suggested prompts.

RTS (`assistant.search.context`) requires a **user token** (`SLACK_USER_TOKEN`) with `search:read.public`/`search:read.private`, obtained via the user OAuth scopes in the manifest.

## Running with Docker

```
docker compose up --build
```
Runs Postgres, applies migrations (`migrate` service, runs once), then starts the app. The MCP server is exposed on `3300`.

## MCP server auth

Set `MCP_SERVER_TOKENS` to one or more comma-separated long random tokens before exposing the server on a reachable network — the server refuses all requests if this is unset (`MCP_AUTH_MODE=bearer`, the default). Callers must send `Authorization: Bearer <token>` and `X-Slack-Team-Id: <team>`. Set `MCP_AUTH_MODE=oauth2` plus `MCP_OAUTH_ISSUER`/`MCP_OAUTH_AUDIENCE` once an OAuth2 issuer is available.

## Tests

- `npm test` — unit tests (no external dependencies required).
- `tests/integration/` — requires Postgres; see its README.
- `tests/e2e/` — requires a Slack developer sandbox workspace; see its README.

## Required accounts

- Slack Developer Program membership + a development workspace
- Anthropic API key (`ANTHROPIC_API_KEY`)
- Optional: Voyage AI key for semantic embeddings (`VOYAGE_API_KEY`), Notion/Linear/Jira/GitHub credentials for external linking
- PostgreSQL with the `vector` and `pg_trgm` extensions available (the `pgvector/pgvector` Docker image ships both)
