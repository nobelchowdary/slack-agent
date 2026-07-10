# 🧠 DecisionIQ — Intelligent Decision Capture & Organizational Memory Agent

> Never lose a team decision again. DecisionIQ automatically captures decisions made in Slack, stores them with full context, and proactively resurfaces them when related topics come up.

---

## 🎯 What it does

| Feature | Description |
|--------|-------------|
| 🤖 Auto Detection | Claude AI reads every message and detects when a decision is made |
| ✅ Confirmation Flow | Asks team to confirm before saving — reduces false positives |
| 💾 Storage | Saves decisions to PostgreSQL with category, date, and who decided |
| 💡 Proactive Recall | Surfaces past decisions automatically when related topics come up |
| 🔍 Search | `/decide recall <topic>` searches all past decisions instantly |
| 📋 Digest | `/decide digest` shows all decisions made this week |
| 📤 Export | `/decide export` exports all decisions to a Notion report |
| 🏠 Dashboard | App Home shows decision stats, recent decisions, and search |
| 🔌 MCP Server | REST API exposing decisions so other AI tools can query them |
| 📝 Notion Sync | Every logged decision automatically syncs to Notion |

---

## 🚀 Quick Start

### Prerequisites
- Node.js 20+
- A Slack workspace
- PostgreSQL database (we recommend [Neon](https://neon.tech) — free tier)
- Anthropic API key
- Notion account (optional, for sync)

### 1. Clone and install
```bash
git clone https://github.com/your-username/decisioniq.git
cd decisioniq
npm install
```

### 2. Set up environment variables
```bash
cp .env.example .env
```
Fill in your credentials in `.env` (see Environment Variables section below).

### 3. Set up the database
The app auto-creates tables on startup. Just make sure your `DATABASE_URL` is set.

### 4. Run the app
```bash
npm start
```

You should see:
```
✅ Database connected!
✅ Tables ready!
🤖 Bot user ID: U...
⚡ DecisionIQ is running!
```

---

## ⚙️ Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `SLACK_BOT_TOKEN` | Bot User OAuth Token (xoxb-...) | ✅ |
| `SLACK_SIGNING_SECRET` | From Basic Information | ✅ |
| `SLACK_APP_TOKEN` | App Level Token (xapp-...) | ✅ |
| `ANTHROPIC_API_KEY` | Claude AI API key | ✅ |
| `DATABASE_URL` | PostgreSQL connection string | ✅ |
| `NOTION_API_KEY` | Notion integration token | Optional |
| `NOTION_DATABASE_ID` | Notion database ID | Optional |
| `PORT` | App port (default: 3000) | Optional |

---

## 🔧 Slack App Setup

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest**
2. Add these **Bot Token Scopes** under OAuth & Permissions:
   - `app_mentions:read`
   - `channels:history`
   - `channels:read`
   - `chat:write`
   - `commands`
   - `users:read`
3. Enable **Socket Mode** and generate an App Token with `connections:write` scope
4. Add **Event Subscriptions**:
   - `app_home_opened`
   - `app_mention`
   - `message.channels`
5. Add **Slash Command**: `/decide`
6. Enable **App Home** → Home Tab
7. Install to workspace and copy tokens to `.env`

---

## 💬 Commands

```
/decide recall <topic>   Search past decisions by topic
/decide digest           Show all decisions from this week
/decide export           Export all decisions to Notion
/decide help             Show available commands
```

---

## 🔌 MCP Server

Run the MCP server alongside the main app:

```bash
npm run mcp
```

Available endpoints:

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Health check |
| `GET /mcp` | MCP manifest listing all tools |
| `POST /mcp/tools/search_decisions` | Search decisions by keyword |
| `POST /mcp/tools/get_recent_decisions` | Get most recent decisions |
| `POST /mcp/tools/get_decision_stats` | Get decision statistics |

Example:
```bash
curl -X POST http://localhost:3001/mcp/tools/search_decisions \
  -H "Content-Type: application/json" \
  -d '{"query": "database"}'
```

---

## 🏗️ Architecture

```
Slack Workspace
      ↓
Bolt.js (Socket Mode)
      ↓
Claude AI (Decision Detection)
      ↓
PostgreSQL (Storage) + Notion (Sync)
      ↓
MCP Server (External API)
```

---

## 📦 Tech Stack

- **Runtime**: Node.js 20+
- **Slack SDK**: Bolt.js (Socket Mode)
- **AI**: Anthropic Claude (claude-sonnet-4-6)
- **Database**: PostgreSQL (Neon)
- **Integrations**: Notion
- **Deployment**: Railway

---

## 🚢 Deployment (Railway)

```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

Set environment variables in Railway dashboard or via CLI:
```bash
railway variables set SLACK_BOT_TOKEN=xoxb-...
railway variables set ANTHROPIC_API_KEY=sk-ant-...
# ... etc
```

---

## 📁 Project Structure

```
decisioniq/
├── src/
│   ├── app.js          # Main Bolt.js app + all handlers
│   └── mcp-server.js   # MCP REST API server
├── .env.example        # Environment variables template
├── package.json
└── README.md
```

---

## 🤝 Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Commit changes: `git commit -m 'Add my feature'`
4. Push and open a PR

---

## 📄 License

MIT License — see LICENSE file for details.

---

Built with ❤️ for the Slack Hackathon 2024
