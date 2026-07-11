# DecisionIQ — Intelligent Decision Capture & Organizational Memory Agent

DecisionIQ is a Slack agent that automatically detects decisions made in conversations, captures them with full context, and proactively resurfaces relevant past decisions when related topics come up — eliminating the #1 productivity killer in distributed teams: lost institutional knowledge.

**Track:** New Slack Agent
**Key Differentiators:** Most Innovative, Best Technological Implementation, Best UX

---

## Implementation Status

The plan below was reviewed against the actual codebase in `src/`; every gap that review found has an implementation here:

- **RTS**: `src/search/rts.ts` wraps `assistant.search.context` with `action_token`; proactive surfacing and `/decide recall` use it with a Postgres fallback (see `src/engine/scorer.ts`).
- **MCP inbound**: `src/mcp/server.ts` + `src/mcp/auth.ts` — every call is authenticated (bearer tokens by default, OAuth2 mode available). No unauthenticated path exists.
- **MCP outbound**: `src/mcp/client.ts` — generic JSON-RPC client, used for Slack's MCP server and available to any MCP-speaking tool.
- **Slack AI / Agent Builder**: `src/events/assistantThread.ts`, `src/agent/` — `assistant_thread_started` handler, suggested prompts, best-effort streamed replies.
- **External integrations**: `src/integrations/` — Notion (existing), plus Linear, Jira, and GitHub, all wired to decision-to-ticket linking (`decision_links` table).
- **Export**: `/decide export [notion|csv|markdown]` (`src/commands/decide.ts`).
- **Relevance scoring**: `src/engine/scorer.ts` — pgvector cosine similarity (Voyage AI embeddings) with trigram fallback when no embeddings provider is configured.
- **Agent Home**: `src/ui/home.ts` — channel/date/participant/category filters, "Catch me up", and thread Q&A for "who made the most decisions" / "conflicting decisions" (`src/agent/thread.ts`).
- **Smart Digest**: `src/digest/scheduler.ts` — hourly cron tick, per-user timezone-aware push, not just the manual `/decide digest` pull.
- **Tags**: free-form (`engine/categorizer.ts::normalizeTags`) alongside the five preset categories.
- **Resilience**: `src/utils/retry.ts` (backoff + jitter, honors `retry-after`) wraps every Slack/DB/Anthropic call; `src/utils/debounce.ts` debounces per-thread detection; LLM failures fall back to keyword matching.
- **Tests**: `tests/unit/` (30 tests, `npm test`), plus `tests/integration/` and `tests/e2e/` scaffolding with setup notes for what needs real credentials.
- **Settings modal**: `src/ui/modals.ts::buildSettingsModal` — digest frequency/hour, timezone, monitored channels, proactive notifications.
- **Deployment**: `Dockerfile` + `docker-compose.yml` (app + Postgres/pgvector + one-shot migration).
- **Docs**: `docs/architecture.md` (with diagram) and `docs/setup.md`.
- **Schema bug**: `src/db/schema.sql` includes `thread_ts`/`full_context` and the `decision_links` table; `tests/unit/schemaConsistency.test.ts` regression-tests schema/insert drift.
- **Scopes/events**: `manifest.json` includes `message.groups`, `assistant_thread_started`, and the full bot scope list from the plan.
- **Model**: intentionally swapped from the planned GPT-4o to Claude (Sonnet 5) — same detection contract, see `src/engine/detector.ts`.

---

## The Problem

In fast-moving Slack workspaces:

- Decisions get buried in threads and channels, never formally documented
- Context is lost when team members switch projects, go on leave, or leave the org
- Decisions get revisited because nobody remembers what was already decided (costs avg. 5.3 hrs/week per knowledge worker)
- New team members spend 2-4 weeks just understanding what's been decided and why
- No single source of truth for "what did we decide about X?"

This is a $47B/year problem across organizations globally (IDC Knowledge Worker Productivity study).

## The Solution

DecisionIQ is a proactive intelligence layer that:

1. **Detects** — Automatically identifies when decisions are made in conversations using AI pattern recognition
2. **Confirms** — Asks participants to confirm and tag the decision (lightweight, non-intrusive)
3. **Indexes** — Stores decisions with full context: who decided, when, why, what alternatives were considered
4. **Recalls** — When related topics come up, proactively surfaces relevant past decisions via RTS
5. **Connects** — Links decisions to action items in external tools (Jira, Linear, Notion, GitHub) via MCP

## Technology Integration

### 1. Real-Time Search API (Primary)
- Search past conversations to find related decisions when new discussions arise
- Semantic search to match topic context (not just keywords)
- Power the `/recall` command to find any past decision
- Context call pattern to pull full thread history around detected decisions
- User disambiguation to properly attribute decisions

### 2. MCP Server Integration
**Outbound MCP Client:** Connect to external tools (Notion, Linear, Jira, GitHub) to:
- Cross-reference decisions with linked action items/tickets
- Sync decision logs to external documentation
- Pull context from external sources when decisions reference them

**Inbound MCP Server:** Expose DecisionIQ as an MCP server so other AI tools can query your team's decision history

### 3. Slack AI Capabilities (Agent Builder)
- Agent surface with split-view container for decision browsing
- Text streaming for decision summaries
- Suggested prompts: "What did we decide about X?", "Show recent decisions in #channel"
- AI-powered decision detection model (identifies decision language patterns)
- Intelligent summarization of decision context

## Core Features

### Feature 1: Automatic Decision Detection
When the agent detects decision language in a conversation, it sends a subtle confirmation:

```
┌─────────────────────────────────────────────────┐
│ Decision Detected                                │
│                                                   │
│ "We'll go with PostgreSQL for the new            │
│  service instead of MongoDB"                     │
│                                                   │
│ Channel: #backend-architecture                   │
│ Participants: @alice, @bob, @carol                │
│ Context: Migration discussion thread              │
│                                                   │
│ [Log Decision] [Edit] [Not a Decision]            │
└─────────────────────────────────────────────────┘
```

### Feature 2: Proactive Context Surfacing
When someone starts discussing a topic with prior decisions, DecisionIQ proactively shares:

```
┌─────────────────────────────────────────────────┐
│ Related Decision Found                            │
│                                                   │
│ On Mar 15, the team decided:                      │
│ "Use PostgreSQL for new services"                 │
│                                                   │
│ Decided by: @alice, @bob, @carol                  │
│ Reason: Better JSON support + team expertise      │
│ Linked: ARCH-142 (Jira)                           │
│                                                   │
│ [View Full Context] [View Thread]                 │
└─────────────────────────────────────────────────┘
```

### Feature 3: Decision Commands
- `/decide log` — Manually log a decision
- `/decide recall <topic>` — Search for past decisions on a topic
- `/decide digest` — Weekly/daily digest of all decisions made
- `/decide export` — Export decision log to Notion/Confluence

### Feature 4: Decision Dashboard (Agent Home)
- Split-view agent surface showing all team decisions
- Filter by channel, date, participant, topic
- Decision analytics: velocity, categories, reversal rate
- Onboarding mode: "Catch me up on decisions in #project-x"

### Feature 5: Smart Digest
- Personalized weekly email/DM with decisions relevant to YOUR channels
- Highlights decisions you might have missed (timezone gaps)
- Shows which decisions led to action items and their status

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    SLACK WORKSPACE                       │
│                                                           │
│  ┌──────────┐  ┌──────────┐  ┌─────────────────────┐    │
│  │ Channels │  │ Threads  │  │ Agent Home Surface   │    │
│  └────┬─────┘  └────┬─────┘  └──────────┬───────────┘    │
│       │             │                    │                │
└───────┼─────────────┼────────────────────┼────────────────┘
        │             │                    │
        ▼             ▼                    ▼
┌─────────────────────────────────────────────────────────┐
│                  DECISIONIQ AGENT                         │
│                  (Bolt.js + Node.js)                       │
│                                                            │
│  ┌─────────────────┐  ┌────────────────────────────┐     │
│  │ Event Listener   │  │   Command Handler          │     │
│  │ (message events) │  │   (/decide, @DecisionIQ)   │     │
│  └────────┬─────────┘  └─────────────┬──────────────┘     │
│           │                          │                    │
│           ▼                          ▼                    │
│  ┌─────────────────────────────────────────────────┐      │
│  │          Decision Detection Engine                │      │
│  │     (LLM-powered pattern recognition)              │      │
│  └────────────────────┬────────────────────────────┘      │
│                        │                                   │
│           ┌────────────┼────────────┐                      │
│           ▼            ▼            ▼                      │
│  ┌──────────────┐ ┌────────┐ ┌──────────────────┐          │
│  │ RTS Search    │ │ Store  │ │ MCP Client        │          │
│  │ Module        │ │ (DB)   │ │ (External Tools)  │          │
│  └──────────────┘ └────────┘ └──────────────────┘          │
│                                                            │
│  ┌─────────────────────────────────────────────────┐      │
│  │          MCP Server (Expose Decision API)          │      │
│  └─────────────────────────────────────────────────┘      │
└─────────────────────────────────────────────────────────┘

External Integrations (via MCP):
┌──────┐  ┌────────┐  ┌────────┐  ┌────────┐
│ Jira │  │ Notion │  │ Linear │  │ GitHub │
└──────┘  └────────┘  └────────┘  └────────┘
```

## Tech Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Bolt.js (Slack SDK) |
| AI/LLM | OpenAI GPT-4o (decision detection + summarization) |
| Database | PostgreSQL (decisions store) + pgvector (semantic search) |
| MCP | Custom MCP server (JSON-RPC 2.0 over Streamable HTTP) |
| Search | Slack Real-Time Search API (`assistant.search.context`) |
| UI | Block Kit (interactive messages, modals, app home) |
| Deployment | Docker + Railway/Render (or Cloud Run) |
| Testing | Vitest + Slack developer environment |

## 6-Day Development Roadmap

### Day 1: Foundation & Core Setup
**Goal:** Working Slack app scaffold with event handling and basic agent surface

- [ ] Join Slack Developer Program, provision developer environment
- [ ] Install Slack CLI, run `slack create agent` for initial scaffold
- [ ] Configure Bolt.js app with required scopes:
  - `app_mentions:read`, `chat:write`, `im:history`, `im:read`, `im:write`
  - `channels:history`, `channels:read`, `groups:history`
  - `search:read.public`, `search:read.private`
  - `assistant:write`, `commands`
- [ ] Set up event subscriptions: `message.channels`, `message.groups`, `app_mention`, `assistant_thread_started`
- [ ] Implement basic message event listener (logs all messages for now)
- [ ] Set up PostgreSQL database with schema:
  - `decisions` table (id, channel_id, thread_ts, summary, full_context, participants, tags, created_at)
  - `decision_links` table (decision_id, external_tool, external_id, url)
- [ ] Create App Home tab with placeholder dashboard (Block Kit)
- [ ] Register slash commands: `/decide`
- [ ] Test: Bot responds to mentions, receives events, app home renders

**Deliverables:** Running Slack app in dev environment · Events flowing into the app · Basic database schema deployed · App Home tab rendering

### Day 2: Decision Detection Engine + RTS Integration
**Goal:** Agent can detect decisions in conversations and search past context

- [ ] Build Decision Detection Engine:
  - LLM prompt that analyzes messages for decision patterns
  - Patterns: "we decided", "let's go with", "the plan is", "agreed:", consensus indicators
  - Returns: decision_summary, confidence_score, participants, category
  - Batch processing (analyze last N messages in a thread for context)
- [ ] Implement Real-Time Search API integration:
  - `assistant.search.context` calls with semantic queries
  - Handle `action_token` from message events and app_mention events
  - Search for related past decisions when new topics arise
  - Context call pattern: pull full thread context around decisions
- [ ] Build confirmation flow (Block Kit interactive message):
  - Decision detected → send confirmation card
  - User confirms → store in database
  - User edits → show modal for editing summary/tags
  - User dismisses → mark as false positive (improves model)
- [ ] Implement `/decide recall <topic>` command:
  - Uses RTS semantic search to find relevant past messages
  - Cross-references with local decision database
  - Returns formatted Block Kit cards with decision history
- [ ] Test: Simulate conversations with decision language, verify detection and RTS search

**Deliverables:** Decision detection working with >80% accuracy · RTS search returning relevant context · Confirmation flow complete with Block Kit UI · `/decide recall` returning formatted results

### Day 3: MCP Integration + External Tool Connections
**Goal:** DecisionIQ connects to external tools and exposes itself as MCP server

- [ ] Build MCP Client module:
  - Connect to Slack MCP server (`https://mcp.slack.com/mcp`) for enhanced search
  - OAuth2 flow for user token acquisition
  - Implement tool calls: search messages, read threads, send messages
- [ ] Build external integrations via MCP/API:
  - Notion integration: Create decision log pages, sync decisions to a database
  - Linear/Jira integration: Link decisions to issues, pull status of linked items
  - GitHub integration: Link decisions to PRs/issues, track implementation status
- [ ] Build DecisionIQ MCP Server:
  - Expose tools: `search_decisions`, `get_decision`, `log_decision`, `get_decision_stats`
  - JSON-RPC 2.0 over Streamable HTTP
  - Authentication: OAuth2 with user tokens
  - This allows other AI tools (Claude, Cursor) to query your team's decisions
- [ ] Implement `/decide export` command:
  - Export decision log to Notion page (formatted)
  - Export to CSV/Markdown
- [ ] Implement decision-to-ticket linking:
  - When a decision is logged, offer to create a linked ticket
  - Show ticket status in decision recall cards
- [ ] Test: End-to-end flow from decision detection → storage → external sync

**Deliverables:** MCP client connecting to Slack MCP server · At least 2 external tool integrations working · DecisionIQ MCP server running and queryable · Export functionality complete

### Day 4: Proactive Intelligence + Agent Surface
**Goal:** Agent proactively surfaces decisions and has a polished agent home

- [ ] Build Proactive Context Engine:
  - When a topic comes up that has prior decisions, automatically surface them
  - Use RTS semantic search to match current conversation topics with past decisions
  - Throttle: max 1 proactive message per channel per 30 min (avoid noise)
  - Relevance scoring: only surface decisions with >0.8 similarity score
- [ ] Implement Agent Home (`app_home`):
  - Decision timeline view (recent decisions, filterable)
  - Team analytics: decisions/week, top decision-makers, most active channels
  - "Catch me up" button: summarize all decisions in a channel since a date
  - Search bar in home tab
- [ ] Build Smart Digest system:
  - Daily/weekly DM to users with decisions from their channels
  - Highlight decisions they may have missed (posted outside their timezone)
  - Include status of linked action items
- [ ] Implement suggested prompts for agent thread:
  - "What did we decide about [project]?"
  - "Show me recent decisions in #channel"
  - "Who made the most decisions this week?"
  - "Are there any conflicting decisions?"
- [ ] Build text streaming responses for agent thread interactions
- [ ] Implement decision categories/tags:
  - Auto-categorize: Architecture, Product, Process, People, Budget
  - Allow custom tags
- [ ] Test: Full agent interaction flow, proactive surfacing, digest generation

**Deliverables:** Proactive decision surfacing working · Polished agent home with analytics · Digest system sending personalized summaries · Agent thread with streaming responses and suggested prompts

### Day 5: Polish, Edge Cases, and UX Refinement
**Goal:** Production-quality UX, error handling, and comprehensive testing

- [ ] UX Polish:
  - Refine all Block Kit layouts for visual consistency
  - Add loading states and error messages
  - Ensure mobile-friendly rendering of all cards
  - Add onboarding flow for first-time users (app home welcome)
  - Add settings modal (notification preferences, channels to monitor, digest frequency)
- [ ] Edge Cases & Error Handling:
  - Handle rate limits gracefully (exponential backoff)
  - Handle cases where RTS returns no results
  - Handle LLM timeout/failure (fallback to keyword matching)
  - Handle deleted messages/channels
  - Permission checks before accessing channels
- [ ] Performance Optimization:
  - Cache frequently accessed decisions
  - Batch RTS queries where possible
  - Debounce decision detection (wait for thread to settle)
- [ ] Security Review:
  - Ensure no data leakage between users (respect Slack permissions)
  - Validate all user inputs
  - Secure token storage
  - Rate limit slash commands
- [ ] Testing:
  - Unit tests for decision detection engine
  - Integration tests for RTS and MCP flows
  - End-to-end test: full lifecycle from detection → confirm → recall → export
  - Test with multiple users in dev environment
  - Invite stakeholders to the workspace
- [ ] Documentation:
  - README with setup instructions
  - Architecture diagram (clean version for documentation)
  - Code comments on key modules

**Deliverables:** All edge cases handled · Comprehensive test suite passing · Security review complete · Stakeholder access granted to workspace · Clean, documented codebase

### Day 6: Demo Video, Documentation & Deployment
**Goal:** Compelling 3-minute demo video and complete project delivery

- [ ] Demo Video Production (target: 2:45):
  - 0:00–0:30 — Hook: "Your team makes 50+ decisions per week in Slack. How many can you remember?" Show the problem with a messy channel.
  - 0:30–1:00 — Show automatic decision detection in real-time. A team discusses and decides on something. DecisionIQ catches it, confirms.
  - 1:00–1:30 — Show recall: A new team member asks "what did we decide about the database?" — agent uses RTS to find and surface the decision with full context.
  - 1:30–2:00 — Show MCP integration: Decision syncs to Notion, links to Jira ticket. Show the DecisionIQ MCP server being queried from Claude.
  - 2:00–2:30 — Show proactive surfacing: Someone starts discussing a topic, agent surfaces relevant past decision before they re-hash it.
  - 2:30–2:45 — Show Agent Home dashboard, weekly digest, team analytics.
- [ ] Create architecture diagram (clean, visual, for documentation)
- [ ] Write project description: feature description, technology usage explanation, impact statement
- [ ] Final environment check: verify all features, stakeholder access, all commands and flows
- [ ] Publish project: upload video, fill project page fields, link workspace URL, attach architecture diagram

**Deliverables:** 3-minute demo video uploaded · Project page complete · All stakeholder access verified · Project live and functional

## Project Strengths

**Technological Implementation** — Uses all three required technologies naturally (not forced). Clean Bolt.js architecture, custom MCP server, full RTS integration with semantic search. Production-quality code.

**Design** — Beautiful Block Kit UI with decision cards, agent home dashboard, interactive confirmations. Proactive UX (agent comes to you, not just responds). Mobile-friendly.

**Potential Impact** — Every team with 5+ people in Slack has this problem. Saves 5+ hrs/week per knowledge worker. Especially powerful for async/distributed teams (Slack's core audience).

**Quality of the Idea** — No existing tool does automatic decision detection + contextual recall + external linking. Combines AI intelligence with Slack-native UX in a way that wouldn't be possible without Slack's platform.

## Competitive Differentiation

| Category | Limitation | DecisionIQ |
|---|---|---|
| Meeting note tools (Otter, Fireflies) | Only capture meetings, miss async Slack decisions | Captures decisions wherever they happen in Slack |
| Slack search | Keyword-only, no decision-specific intelligence | Semantic, decision-aware search |
| Knowledge base tools (Notion, Confluence) | Require manual documentation, people don't do it | Automatic capture, no manual effort |
| AI chatbots in Slack | Reactive only, don't detect and capture decisions | Automatic detection + proactive recall + external linking |

## File Structure

```
decisioniq/
├── package.json
├── manifest.json              (Slack app manifest)
├── slack.json                 (Slack CLI config)
├── .env.example
├── src/
│   ├── app.ts                 (Bolt.js app initialization)
│   ├── events/
│   │   ├── message.ts         (Message event handler)
│   │   ├── appMention.ts      (App mention handler)
│   │   └── appHome.ts         (App Home tab handler)
│   ├── commands/
│   │   └── decide.ts          (/decide command handler)
│   ├── agent/
│   │   ├── thread.ts          (Agent thread interactions)
│   │   ├── prompts.ts         (Suggested prompts)
│   │   └── streaming.ts       (Text streaming responses)
│   ├── engine/
│   │   ├── detector.ts        (Decision detection - LLM)
│   │   ├── scorer.ts          (Relevance scoring)
│   │   └── categorizer.ts     (Auto-categorization)
│   ├── search/
│   │   ├── rts.ts             (Real-Time Search API client)
│   │   ├── context.ts         (Context retrieval patterns)
│   │   └── proactive.ts       (Proactive surfacing logic)
│   ├── mcp/
│   │   ├── client.ts          (MCP client - connect to Slack + external)
│   │   ├── server.ts          (MCP server - expose DecisionIQ tools)
│   │   └── tools.ts           (MCP tool definitions)
│   ├── integrations/
│   │   ├── notion.ts          (Notion sync)
│   │   ├── linear.ts          (Linear integration)
│   │   └── github.ts          (GitHub integration)
│   ├── ui/
│   │   ├── blocks.ts          (Block Kit builders)
│   │   ├── modals.ts          (Interactive modals)
│   │   └── home.ts            (App Home view builder)
│   ├── db/
│   │   ├── schema.sql         (Database schema)
│   │   ├── client.ts          (Database client)
│   │   └── queries.ts         (Query helpers)
│   └── utils/
│       ├── throttle.ts        (Rate limiting/throttling)
│       ├── permissions.ts     (Permission checks)
│       └── config.ts          (Configuration)
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/
│   ├── architecture.png       (Architecture diagram)
│   └── setup.md               (Setup guide)
├── Dockerfile
└── docker-compose.yml
```

## Required Accounts & Access

- [ ] Slack Developer Program membership
- [ ] Slack Developer Environment (provisioned)
- [ ] OpenAI API key (GPT-4o)
- [ ] PostgreSQL instance (Neon/Supabase free tier)
- [ ] Notion API key (integration)
- [ ] Railway/Render account (deployment)
- [ ] YouTube account (demo video upload)

## Key Implementation Notes

1. **Decision Detection Prompt** — Use a system prompt that defines decision patterns: explicit ("we decided X"), implicit ("let's go with X"), consensus ("everyone agreed on X"). Include confidence scoring.
2. **RTS Best Practices** — Always use `action_token` from events. Combine keyword + semantic search. Use `include_context_messages: true` for surrounding context. Respect rate limits.
3. **MCP Server Implementation** — Use JSON-RPC 2.0 over Streamable HTTP at a custom endpoint. Register tools with machine-readable descriptions. Handle authentication via OAuth2 user tokens.
4. **Proactive Surfacing Throttling** — Don't spam channels. Max 1 proactive decision recall per channel per 30 minutes. Only surface decisions with >0.8 relevance. Let users mute per-channel.
5. **Block Kit UX** — Use section blocks with accessory buttons. Context blocks for metadata. Actions blocks for confirm/edit/dismiss. Keep cards compact (mobile-friendly).

## Risk Mitigation

| Risk | Mitigation |
|---|---|
| LLM false positives (detecting non-decisions) | Confidence threshold + user confirmation step |
| RTS rate limits | Caching + batch queries + exponential backoff |
| Demo complexity | Script demo scenarios in advance, pre-seed dev environment with realistic conversations |
| MCP server complexity | Start with 2-3 simple tools, expand if time permits |
| Stakeholder access | Set up access on Day 5, verify login on Day 6 morning |
