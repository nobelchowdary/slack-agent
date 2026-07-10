# 🛠️ DecisionIQ — Installation Guide

Step-by-step guide to get DecisionIQ running from scratch.

---

## Step 1 — Clone the repo

```bash
git clone https://github.com/your-username/decisioniq.git
cd decisioniq
npm install
```

---

## Step 2 — Create a Slack App

1. Go to [api.slack.com/apps](https://api.slack.com/apps)
2. Click **Create New App** → **From scratch**
3. Name it `DecisionIQ`, select your workspace

### Add Bot Token Scopes
Go to **OAuth & Permissions** → **Bot Token Scopes** → Add:
- `app_mentions:read`
- `channels:history`
- `channels:read`
- `chat:write`
- `chat:write.public`
- `commands`
- `users:read`

### Enable Socket Mode
Go to **Socket Mode** → Enable → Generate token → name it `socket-token` → scope: `connections:write` → copy as `SLACK_APP_TOKEN`

### Add Event Subscriptions
Go to **Event Subscriptions** → Enable → Add bot events:
- `app_home_opened`
- `app_mention`
- `message.channels`
- Click **Save Changes**

### Add Slash Command
Go to **Slash Commands** → **Create New Command**:
- Command: `/decide`
- Request URL: `https://example.com`
- Description: `Manage team decisions`
- Click **Save**

### Enable App Home
Go to **App Home** → Enable **Home Tab**

### Install App
Go to **Install App** → **Install to Workspace** → Allow
Copy **Bot User OAuth Token** as `SLACK_BOT_TOKEN`

### Get Signing Secret
Go to **Basic Information** → copy **Signing Secret** as `SLACK_SIGNING_SECRET`

---

## Step 3 — Set up PostgreSQL (Neon)

1. Go to [neon.tech](https://neon.tech) → Sign up free
2. Create a new project → name it `decisioniq`
3. Copy the connection string as `DATABASE_URL`

---

## Step 4 — Get Anthropic API Key

1. Go to [console.anthropic.com](https://console.anthropic.com)
2. **API Keys** → **Create Key**
3. Copy as `ANTHROPIC_API_KEY`

---

## Step 5 — Set up Notion (Optional)

1. Go to [notion.so/my-integrations](https://www.notion.so/my-integrations)
2. **New Integration** → name it `DecisionIQ` → Submit
3. Copy **Internal Integration Token** as `NOTION_API_KEY`
4. Create a Notion database with columns: `Summary`, `Category`, `Date`, `Decided By`
5. Open the database → **•••** → **Connections** → Add `DecisionIQ`
6. Copy the database ID from the URL as `NOTION_DATABASE_ID`

---

## Step 6 — Configure Environment

```bash
cp .env.example .env
open -e .env
```

Fill in all values:
```
SLACK_BOT_TOKEN=xoxb-...
SLACK_SIGNING_SECRET=...
SLACK_APP_TOKEN=xapp-...
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=postgresql://...
NOTION_API_KEY=secret_...
NOTION_DATABASE_ID=...
PORT=3000
```

---

## Step 7 — Run the App

```bash
npm start
```

Expected output:
```
✅ Database connected!
✅ Tables ready!
🤖 Bot user ID: U...
⚡ DecisionIQ is running!
✅ Now connected to Slack
```

---

## Step 8 — Run the MCP Server (Optional)

Open a second terminal:
```bash
npm run mcp
```

Expected output:
```
🔌 MCP Server running on http://localhost:3001
```

---

## Step 9 — Test in Slack

1. Invite the bot to a channel: `/invite @DecisionIQ`
2. Send a decision message: `We decided to use PostgreSQL for the database`
3. Click **✅ Log Decision** on the card that appears
4. Try `/decide recall database`
5. Open App Home by clicking DecisionIQ in the sidebar

---

## Step 10 — Deploy to Railway (Production)

```bash
npm install -g @railway/cli
railway login
railway init
railway up
```

Set environment variables:
```bash
railway variables set SLACK_BOT_TOKEN=xoxb-...
railway variables set SLACK_SIGNING_SECRET=...
railway variables set SLACK_APP_TOKEN=xapp-...
railway variables set ANTHROPIC_API_KEY=sk-ant-...
railway variables set DATABASE_URL=postgresql://...
railway variables set NOTION_API_KEY=secret_...
railway variables set NOTION_DATABASE_ID=...
railway variables set PORT=3000
```

Your bot is now running 24/7 in the cloud! 🚀

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `Database connection failed` | Check `DATABASE_URL` in `.env` |
| `/decide` not working | Reinstall app in Slack after adding slash command |
| Bot not responding | Check `message.channels` is in Event Subscriptions |
| Notion sync failing | Make sure integration is connected to the database |
| Detection error | Check `ANTHROPIC_API_KEY` is valid |
