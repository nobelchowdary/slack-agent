# DecisionIQ — Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────┐
│                    SLACK WORKSPACE                       │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────────┐  │
│  │ Channels │  │ App Home │  │   /decide commands   │  │
│  └────┬─────┘  └────┬─────┘  └──────────┬───────────┘  │
└───────┼─────────────┼────────────────────┼──────────────┘
        │             │                    │
        ▼             ▼                    ▼
┌─────────────────────────────────────────────────────────┐
│              DECISIONIQ AGENT (Bolt.js)                  │
│  ┌──────────────────┐  ┌──────────────────────────────┐ │
│  │ Detection Engine │  │     Command Handler          │ │
│  │  (Claude AI)     │  │  recall·digest·export·log    │ │
│  └────────┬─────────┘  └──────────────────────────────┘ │
│           │                                              │
│  ┌────────▼─────────┐  ┌──────────────────────────────┐ │
│  │ Proactive Engine │  │      MCP Server              │ │
│  │ (topic matching) │  │    (JSON-RPC 2.0)            │ │
│  └──────────────────┘  └──────────────────────────────┘ │
└─────────────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────────────┐
│              PostgreSQL (Neon)                           │
│         decisions · decision_links · settings           │
└─────────────────────────────────────────────────────────┘
        │
        ▼
┌──────────┐  ┌──────────┐  ┌──────────┐
│  Notion  │  │ Railway  │  │ AI Tools │
│  (sync)  │  │ (deploy) │  │ via MCP  │
└──────────┘  └──────────┘  └──────────┘
```

## Components

### Slack Bot (src/app.js)
- Bolt.js with Socket Mode
- Listens to all channel messages
- Runs Claude AI on each message (single LLM call)
- Posts confirmation cards, handles button clicks
- App Home dashboard with stats and search

### Decision Detection Engine
- Single Claude `claude-sonnet-4-6` call per message
- Returns: `is_decision`, `confidence`, `summary`, `category`, `topics`
- Confidence threshold: 0.75
- Auto-categorizes: architecture, product, process, people, budget, general

### Proactive Intelligence
- Extracts topics from non-decision messages (same LLM call)
- Searches DB for related past decisions
- 30-minute cooldown per channel to prevent spam

### MCP Server (src/mcp-server.js)
- JSON-RPC 2.0 over Streamable HTTP
- Tools: `search_decisions`, `get_recent_decisions`, `get_decision_stats`, `log_decision`
- Any AI tool (Claude, Cursor) can query team decisions

### External Integrations
- **Notion**: Auto-syncs every logged decision to a Notion database
- **Railway**: Cloud deployment, runs 24/7

## Data Flow

1. Message sent in Slack channel
2. Bot receives via Socket Mode
3. Claude analyzes message (is_decision + topics in one call)
4. If decision → post confirmation card
5. User clicks Log Decision → save to PostgreSQL + sync to Notion
6. If not decision → search DB for related past decisions → surface proactively

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 20 |
| Slack SDK | Bolt.js (Socket Mode) |
| AI | Anthropic Claude (claude-sonnet-4-6) |
| Database | PostgreSQL via Neon |
| MCP | @modelcontextprotocol/sdk |
| Notion | @notionhq/client |
| Deployment | Railway + Docker |
