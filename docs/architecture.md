# Architecture

```mermaid
flowchart TB
    subgraph Slack["Slack Workspace"]
        Channels[Channels / Threads]
        AgentHome[Agent Home Surface]
        AssistantThread[Assistant Thread]
    end

    subgraph App["DecisionIQ (Bolt.js + Node.js)"]
        EventListener[Event Listener\nmessage.*, app_mention]
        CommandHandler["/decide command handler"]
        AssistantHandler[assistant_thread_started\nhandler]
        Detector[Decision Detection Engine\nClaude + keyword fallback\ndebounced per-thread]
        Scorer[Relevance Scorer\npgvector cosine / trigram fallback]
        RTS[RTS Client\nassistant.search.context]
        Proactive[Proactive Surfacing\nthrottled 1/channel/30min]
        Digest[Digest Scheduler\nnode-cron, per-user timezone]
        McpServer[Inbound MCP Server\nJSON-RPC 2.0, bearer/OAuth2 auth]
        McpClient[Outbound MCP Client\nSlack MCP + generic]
        DB[(Postgres + pgvector)]
    end

    subgraph External["External Tools (via MCP / API)"]
        Notion
        Linear
        Jira
        GitHub
    end

    Channels --> EventListener
    Channels --> CommandHandler
    AssistantThread --> AssistantHandler
    EventListener --> Detector
    Detector --> DB
    Detector --> Proactive
    Proactive --> RTS
    Proactive --> Scorer
    Scorer --> DB
    CommandHandler --> Scorer
    CommandHandler --> Digest
    AgentHome --> DB
    Digest --> DB
    McpServer --> DB
    McpClient --> External
    CommandHandler --> External
    Detector -. "decision-to-ticket link" .-> External
```

## Module map

| Path | Responsibility |
|---|---|
| `src/app.ts` | Bootstraps the Bolt app, MCP server, and digest scheduler |
| `src/events/` | `message.channels/groups/im`, `app_mention`, `app_home_opened`, `assistant_thread_started` |
| `src/commands/decide.ts` | `/decide log\|recall\|digest\|export` |
| `src/engine/` | Decision detection (Claude + keyword fallback), categorization, relevance scoring |
| `src/search/` | RTS (`assistant.search.context`) client, thread/channel context pulls, proactive surfacing |
| `src/mcp/` | Inbound MCP server (authenticated) and outbound MCP client |
| `src/integrations/` | Notion, Linear, Jira, GitHub — decision-to-ticket linking |
| `src/ui/` | Block Kit builders: cards, modals (edit + settings), App Home |
| `src/db/` | Schema, pooled client with retry, all queries |
| `src/digest/` | Scheduled per-user DM digest |
| `src/utils/` | Retry/backoff, debounce, permissions, CSV export, config |

## Key design decisions

- **Model**: Claude (Sonnet 5) instead of the originally planned GPT-4o — same JSON-schema contract in `engine/detector.ts`, swappable if that needs revisiting.
- **Embeddings**: Anthropic has no embeddings endpoint; Voyage AI (Anthropic's recommended partner) is used when `VOYAGE_API_KEY` is set. Without it, relevance scoring falls back to Postgres trigram similarity (`pg_trgm`) rather than failing.
- **MCP auth**: bearer-token mode is the default (`MCP_SERVER_TOKENS`); `MCP_AUTH_MODE=oauth2` validates issuer/audience/expiry against `MCP_OAUTH_ISSUER`/`MCP_OAUTH_AUDIENCE`. Every inbound call is authenticated — there is no unauthenticated path.
- **Resilience**: all Slack/DB/Anthropic calls go through `utils/retry.ts` (exponential backoff + jitter, honors Slack's `retry-after`). LLM detection has a 12s timeout with a keyword-match fallback so detection never goes fully dark. Message-triggered detection is debounced per-thread (`utils/debounce.ts`) so a burst of messages costs one LLM call, not N.
