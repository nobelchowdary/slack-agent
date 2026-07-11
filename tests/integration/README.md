# Integration tests

These require a running Postgres instance (see `docker-compose.yml` — `docker compose up db` then `npm run migrate`). They are not included in `npm test` by default because CI doesn't provision a database yet.

Planned coverage:
- `db/queries.ts` against a real Postgres + pgvector instance (insert → search → link → stats round trip)
- `mcp/server.ts` end-to-end JSON-RPC calls over HTTP, including the auth-rejection paths
- RTS (`search/rts.ts`) and integrations (`integrations/*.ts`) against recorded HTTP fixtures (nock/msw), since they call external APIs

To run once a DB is available:
```
DATABASE_URL=postgres://decisioniq:decisioniq@localhost:5432/decisioniq npx vitest run tests/integration
```
