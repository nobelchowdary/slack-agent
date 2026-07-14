require('dotenv').config();
const { App } = require('@slack/bolt');
const { Pool } = require('pg');
const Anthropic = require('@anthropic-ai/sdk');
const { Client } = require('@notionhq/client');
const cron = require('node-cron');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const notion = new Client({ auth: process.env.NOTION_API_KEY });

const proactiveCooldown = new Map();
function isOnCooldown(channelId) {
  const last = proactiveCooldown.get(channelId);
  return last && (Date.now() - last) < 30 * 60 * 1000;
}
function setCooldown(channelId) {
  proactiveCooldown.set(channelId, Date.now());
}

let botUserId = null;

async function connectDB() {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    console.log('✅ Database connected!');
  } catch (err) {
    console.error('❌ Database connection failed:', err.message);
  }
}

async function createTables() {
  // decisions table — full schema including all columns
  await pool.query(`
    CREATE TABLE IF NOT EXISTS decisions (
      id SERIAL PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      full_context TEXT,
      thread_ts TEXT,
      decided_by TEXT[],
      category TEXT DEFAULT 'general',
      tags TEXT[] DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  // Add columns if they don't exist (for existing databases)
  await pool.query(`
    ALTER TABLE decisions
      ADD COLUMN IF NOT EXISTS thread_ts TEXT,
      ADD COLUMN IF NOT EXISTS full_context TEXT,
      ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}';
  `);

  // decision_links table — links decisions to external tools
  await pool.query(`
    CREATE TABLE IF NOT EXISTS decision_links (
      id SERIAL PRIMARY KEY,
      decision_id INTEGER REFERENCES decisions(id) ON DELETE CASCADE,
      external_tool TEXT NOT NULL,
      external_id TEXT,
      external_url TEXT,
      title TEXT,
      status TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  console.log('✅ Tables ready!');
}

async function syncToNotion(summary, category, decidedBy) {
  try {
    await notion.pages.create({
      parent: { database_id: process.env.NOTION_DATABASE_ID },
      properties: {
        Summary: { title: [{ text: { content: summary } }] },
        Category: { select: { name: category } },
        Date: { date: { start: new Date().toISOString().split('T')[0] } },
        'Decided By': { rich_text: [{ text: { content: decidedBy.join(', ') } }] },
      },
    });
    console.log('✅ Synced to Notion!');
  } catch (err) {
    console.error('❌ Notion sync failed:', err.message);
  }
}

// Keyword fallback when LLM fails
function keywordFallback(messageText) {
  const lower = messageText.toLowerCase();
  const decisionKeywords = ['we decided', "let's go with", 'agreed', 'we will use', 'going with', 'the plan is', "we'll use", 'decided to', 'we are going to'];
  const is_decision = decisionKeywords.some(k => lower.includes(k));
  const words = lower.split(/\s+/).filter(w => w.length > 4).slice(0, 3);
  return {
    is_decision,
    confidence: is_decision ? 0.76 : 0.3,
    summary: is_decision ? messageText.substring(0, 120) : null,
    category: 'general',
    topics: words,
    fallback: true,
  };
}

// Single LLM call for both detection and topic extraction
async function analyzeMessage(messageText) {
  // Timeout after 8 seconds
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('LLM timeout')), 8000)
  );

  try {
    const llmCall = anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 400,
      messages: [{
        role: 'user',
        content: `Analyze this Slack message. Reply in this exact JSON format only, no other text:
{
  "is_decision": true or false,
  "confidence": 0.0 to 1.0,
  "summary": "one sentence summary if decision, or null",
  "category": "architecture|product|process|people|budget|general or null",
  "topics": ["2-3 short keyword strings representing the main topics"]
}

Message: "${messageText}"

Decision indicators: "we decided", "let's go with", "agreed", "we will", "going with", "the plan is", "we'll use", "decided to".`
      }]
    });

    const response = await Promise.race([llmCall, timeout]);
    let text = response.content[0].text.trim();
    text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(text);
  } catch (err) {
    console.warn('LLM failed, using keyword fallback:', err.message);
    return keywordFallback(messageText);
  }
}

const app = new App({
  token: process.env.SLACK_BOT_TOKEN,
  signingSecret: process.env.SLACK_SIGNING_SECRET,
  socketMode: true,
  appToken: process.env.SLACK_APP_TOKEN,
  port: process.env.PORT || 3000,
});

app.event('app_mention', async ({ event, say }) => {
  await say(`👋 Hey <@${event.user}>! I'm DecisionIQ. I'll help capture your team's decisions.`);
});

app.message(async ({ message, client }) => {
  if (message.subtype) return;
  if (!message.text || message.text.length < 15) return;
  if (message.bot_id) return;
  if (botUserId && message.user === botUserId) return;

  try {
    const result = await analyzeMessage(message.text);
    console.log(`Message: "${message.text.substring(0, 50)}..."`);
    console.log(`Detection: is_decision=${result.is_decision}, confidence=${result.confidence}`);

    if (result.is_decision && result.confidence >= 0.75) {
      console.log(`✅ Decision detected: "${result.summary}"`);
      await client.chat.postMessage({
        channel: message.channel,
        thread_ts: message.ts,
        text: `🧠 Decision Detected: "${result.summary}"`,
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: '🧠 Decision Detected', emoji: true } },
          { type: 'section', text: { type: 'mrkdwn', text: `*"${result.summary}"*` } },
          { type: 'context', elements: [
            { type: 'mrkdwn', text: `📁 Category: *${result.category}*` },
            { type: 'mrkdwn', text: `🎯 Confidence: *${Math.round(result.confidence * 100)}%*` },
          ]},
          { type: 'actions', elements: [
            {
              type: 'button',
              text: { type: 'plain_text', text: '✅ Log Decision', emoji: true },
              style: 'primary',
              action_id: 'log_decision',
              value: JSON.stringify({ summary: result.summary, category: result.category, channel: message.channel, user: message.user, thread_ts: message.ts, full_context: message.text }),
            },
            {
              type: 'button',
              text: { type: 'plain_text', text: '✏️ Edit', emoji: true },
              action_id: 'edit_decision',
              value: JSON.stringify({ summary: result.summary, category: result.category, channel: message.channel, user: message.user, thread_ts: message.ts, full_context: message.text }),
            },
            {
              type: 'button',
              text: { type: 'plain_text', text: '❌ Not a Decision', emoji: true },
              style: 'danger',
              action_id: 'dismiss_decision',
            },
          ]},
        ],
      });

    } else if (!result.is_decision && !isOnCooldown(message.channel)) {
      const topics = result.topics || [];
      console.log('Extracted topics:', topics);

      const conditions = topics.map((_, i) => `summary ILIKE $${i + 1}`).join(' OR ');
      const params = topics.map(t => `%${t}%`);
      const related = await pool.query(
        `SELECT * FROM decisions WHERE (${conditions}) ORDER BY created_at DESC LIMIT 1`,
        params
      );

      if (related.rows.length > 0) {
        const d = related.rows[0];
        setCooldown(message.channel);
        console.log(`💡 Surfacing related decision: "${d.summary}"`);
        await client.chat.postMessage({
          channel: message.channel,
          thread_ts: message.ts,
          text: `💡 Related past decision found`,
          blocks: [
            { type: 'section', text: { type: 'mrkdwn', text: `💡 *Related Decision Found*\n*"${d.summary}"*` } },
            { type: 'context', elements: [
              { type: 'mrkdwn', text: `📅 ${new Date(d.created_at).toLocaleDateString()}` },
              { type: 'mrkdwn', text: `📁 ${d.category}` },
            ]},
          ],
        });
      }
    }
  } catch (err) {
    console.error('Detection error:', err.message);
  }
});

app.action('log_decision', async ({ body, ack, client }) => {
  await ack();
  const data = JSON.parse(body.actions[0].value);

  await pool.query(
    `INSERT INTO decisions (workspace_id, channel_id, summary, decided_by, category, thread_ts, full_context) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [body.team.id, data.channel, data.summary, [data.user], data.category, data.thread_ts || null, data.full_context || null]
  );

  let userName = data.user;
  try {
    const userInfo = await client.users.info({ user: data.user });
    userName = userInfo.user.profile.real_name || userInfo.user.name || data.user;
  } catch (err) {
    console.error('Could not resolve user:', err.message);
  }
  await syncToNotion(data.summary, data.category, [userName]);

  await client.chat.update({
    channel: body.channel.id,
    ts: body.message.ts,
    text: `✅ Decision logged!`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `✅ *Decision logged & synced to Notion!*\n_"${data.summary}"_` } },
    ],
  });
});

app.action('dismiss_decision', async ({ body, ack, client }) => {
  await ack();
  await client.chat.update({
    channel: body.channel.id,
    ts: body.message.ts,
    text: `Dismissed`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `_Dismissed — not a decision._` } },
    ],
  });
});

app.action('edit_decision', async ({ body, ack, client }) => {
  await ack();
  const data = JSON.parse(body.actions[0].value);

  await client.views.open({
    trigger_id: body.trigger_id,
    view: {
      type: 'modal',
      callback_id: 'edit_decision_submit',
      private_metadata: JSON.stringify({ ...data, message_ts: body.message.ts, channel_id: body.channel.id }),
      title: { type: 'plain_text', text: '✏️ Edit Decision' },
      submit: { type: 'plain_text', text: 'Log Decision' },
      close: { type: 'plain_text', text: 'Cancel' },
      blocks: [
        {
          type: 'input',
          block_id: 'summary_block',
          label: { type: 'plain_text', text: 'Decision Summary' },
          element: {
            type: 'plain_text_input',
            action_id: 'summary',
            initial_value: data.summary,
            placeholder: { type: 'plain_text', text: 'What was decided?' },
          },
        },
        {
          type: 'input',
          block_id: 'category_block',
          label: { type: 'plain_text', text: 'Category' },
          element: {
            type: 'static_select',
            action_id: 'category',
            initial_option: (() => {
              const map = {
                architecture: '🏗️ Architecture',
                product: '📦 Product',
                process: '⚙️ Process',
                people: '👥 People',
                budget: '💰 Budget',
                general: '📋 General',
              };
              const label = map[data.category] || '📋 General';
              const val = map[data.category] ? data.category : 'general';
              return { text: { type: 'plain_text', text: label }, value: val };
            })(),
            options: [
              { text: { type: 'plain_text', text: '🏗️ Architecture' }, value: 'architecture' },
              { text: { type: 'plain_text', text: '📦 Product' }, value: 'product' },
              { text: { type: 'plain_text', text: '⚙️ Process' }, value: 'process' },
              { text: { type: 'plain_text', text: '👥 People' }, value: 'people' },
              { text: { type: 'plain_text', text: '💰 Budget' }, value: 'budget' },
              { text: { type: 'plain_text', text: '📋 General' }, value: 'general' },
            ],
          },
        },
      ],
    },
  });
});

app.view('edit_decision_submit', async ({ ack, body, view, client }) => {
  await ack();
  const meta = JSON.parse(view.private_metadata);
  const summary = view.state.values.summary_block.summary.value;
  const category = view.state.values.category_block.category.selected_option.value;

  await pool.query(
    `INSERT INTO decisions (workspace_id, channel_id, summary, decided_by, category, thread_ts, full_context)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [body.team.id, meta.channel, summary, [meta.user], category, meta.thread_ts || null, meta.full_context || null]
  );

  let userName = meta.user;
  try {
    const userInfo = await client.users.info({ user: meta.user });
    userName = userInfo.user.profile.real_name || userInfo.user.name || meta.user;
  } catch (err) {}
  await syncToNotion(summary, category, [userName]);

  await client.chat.update({
    channel: meta.channel_id,
    ts: meta.message_ts,
    text: '✅ Decision logged!',
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `✅ *Decision logged & synced to Notion!*\n_${summary}_` } },
    ],
  });
});

app.command('/decide', async ({ command, ack, respond, client }) => {
  await ack();
  const text = command.text.trim();

  if (!text) {
    await respond({
      blocks: [
        { type: 'header', text: { type: 'plain_text', text: '🧠 DecisionIQ', emoji: true } },
        { type: 'section', text: { type: 'mrkdwn', text: '`/decide recall <topic>` — Search past decisions\n`/decide digest` — This weeks decisions\n`/decide export` — Export to Notion\n`/decide help` — Show this message' } },
      ],
    });
    return;
  }

  const [subcommand, ...args] = text.split(' ');

  switch (subcommand) {
    case 'recall': {
      const topic = args.join(' ');
      if (!topic) { await respond('Example: `/decide recall database`'); return; }
      const workspaceId = command.team_id;
      const results = await pool.query(
        `SELECT * FROM decisions
         WHERE workspace_id = $1
         AND (summary ILIKE $2 OR $3 = ANY(tags) OR full_context ILIKE $2)
         ORDER BY created_at DESC LIMIT 5`,
        [workspaceId, `%${topic}%`, topic.toLowerCase()]
      );
      if (results.rows.length === 0) { await respond(`No decisions found about *"${topic}"*.`); return; }

      // Fetch links for each decision
      const decisionIds = results.rows.map(d => d.id);
      const links = decisionIds.length > 0 ? await pool.query(
        `SELECT * FROM decision_links WHERE decision_id = ANY($1)`,
        [decisionIds]
      ) : { rows: [] };
      const linkMap = {};
      links.rows.forEach(l => {
        if (!linkMap[l.decision_id]) linkMap[l.decision_id] = [];
        linkMap[l.decision_id].push(l);
      });

      const decisionBlocks = results.rows.flatMap(d => {
        const dLinks = linkMap[d.id] || [];
        const linkText = dLinks.length > 0
          ? '\n  🔗 ' + dLinks.map(l => `<${l.external_url}|${l.title || l.external_tool}>`).join(' · ')
          : '';
        return [
          {
            type: 'section',
            text: { type: 'mrkdwn', text: `• *${d.summary}*\n  _${new Date(d.created_at).toLocaleDateString()} · ${d.category}${d.tags && d.tags.length ? ' · 🏷️ ' + d.tags.join(', ') : ''}_${linkText}` },
            accessory: {
              type: 'button',
              text: { type: 'plain_text', text: '🔗 Add Link', emoji: true },
              action_id: 'add_decision_link',
              value: String(d.id),
            },
          },
        ];
      });

      await respond({ blocks: [
        { type: 'header', text: { type: 'plain_text', text: `🔍 Decisions about "${topic}"`, emoji: true } },
        ...decisionBlocks,
      ]});
      break;
    }
    case 'log': {
      await client.views.open({
        trigger_id: command.trigger_id,
        view: {
          type: 'modal',
          callback_id: 'manual_log_submit',
          private_metadata: JSON.stringify({ workspace_id: command.team_id, channel_id: command.channel_id, user: command.user_id }),
          title: { type: 'plain_text', text: '📝 Log a Decision' },
          submit: { type: 'plain_text', text: 'Log Decision' },
          close: { type: 'plain_text', text: 'Cancel' },
          blocks: [
            {
              type: 'input',
              block_id: 'summary_block',
              label: { type: 'plain_text', text: 'What was decided?' },
              element: { type: 'plain_text_input', action_id: 'summary', placeholder: { type: 'plain_text', text: 'e.g. We will use PostgreSQL for the new service' } },
            },
            {
              type: 'input',
              block_id: 'category_block',
              label: { type: 'plain_text', text: 'Category' },
              element: {
                type: 'static_select',
                action_id: 'category',
                initial_option: { text: { type: 'plain_text', text: '📋 General' }, value: 'general' },
                options: [
                  { text: { type: 'plain_text', text: '🏗️ Architecture' }, value: 'architecture' },
                  { text: { type: 'plain_text', text: '📦 Product' }, value: 'product' },
                  { text: { type: 'plain_text', text: '⚙️ Process' }, value: 'process' },
                  { text: { type: 'plain_text', text: '👥 People' }, value: 'people' },
                  { text: { type: 'plain_text', text: '💰 Budget' }, value: 'budget' },
                  { text: { type: 'plain_text', text: '📋 General' }, value: 'general' },
                ],
              },
            },
            {
              type: 'input',
              block_id: 'rationale_block',
              optional: true,
              label: { type: 'plain_text', text: 'Why was this decided? (optional)' },
              element: { type: 'plain_text_input', action_id: 'rationale', multiline: true, placeholder: { type: 'plain_text', text: 'Reasons, constraints, context...' } },
            },
            {
              type: 'input',
              block_id: 'tags_block',
              optional: true,
              label: { type: 'plain_text', text: 'Tags (comma-separated, optional)' },
              element: { type: 'plain_text_input', action_id: 'tags', placeholder: { type: 'plain_text', text: 'e.g. database, backend, Q3-2026' } },
            },
          ],
        },
      });
      break;
    }
    case 'dbtest': {
      const count = await pool.query('SELECT COUNT(*) FROM decisions WHERE workspace_id = $1', [command.team_id]);
      await respond(`✅ Database working! Total decisions stored: *${count.rows[0].count}*`);
      break;
    }
    case 'digest': {
      const decisions = await pool.query(
        "SELECT * FROM decisions WHERE workspace_id = $1 AND created_at > NOW() - INTERVAL '7 days' ORDER BY created_at DESC",
        [command.team_id]
      );
      if (decisions.rows.length === 0) { await respond('No decisions made this week yet!'); return; }
      const lines = decisions.rows.map((d, i) =>
        `${i + 1}. *${d.summary}*\n   _${new Date(d.created_at).toLocaleDateString()} · ${d.category}_`
      ).join('\n\n');
      await respond({
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: '📋 This Weeks Decisions', emoji: true } },
          { type: 'section', text: { type: 'mrkdwn', text: lines } },
          { type: 'context', elements: [{ type: 'mrkdwn', text: `Total: *${decisions.rows.length}* decisions this week` }] },
        ],
      });
      break;
    }
    case 'export': {
      const exportFormat = args[0] || 'notion';
      const all = await pool.query('SELECT * FROM decisions WHERE workspace_id = $1 ORDER BY category, created_at DESC', [command.team_id]);
      if (all.rows.length === 0) { await respond('No decisions to export yet!'); return; }

      if (exportFormat === 'csv') {
        const header = 'ID,Summary,Category,Date,Channel';
        const rows = all.rows.map(d =>
          d.id + ',"' + d.summary.replace(/"/g, '\"') + '",' + d.category + ',' + new Date(d.created_at).toLocaleDateString() + ',' + d.channel_id
        );
        const csv = [header, ...rows].join('\n');
        await respond({ blocks: [
          { type: 'section', text: { type: 'mrkdwn', text: '*CSV Export (' + all.rows.length + ' decisions):*' } },
          { type: 'section', text: { type: 'mrkdwn', text: '```' + csv + '```' } },
        ]});
        return;
      }

      if (exportFormat === 'markdown' || exportFormat === 'md') {
        const grouped = {};
        all.rows.forEach(d => {
          if (!grouped[d.category]) grouped[d.category] = [];
          grouped[d.category].push(d);
        });
        let md = '# DecisionIQ Export\n\nTotal: ' + all.rows.length + '\n\n';
        Object.entries(grouped).forEach(([cat, decisions]) => {
          md += '## ' + cat.toUpperCase() + '\n\n';
          decisions.forEach(d => { md += '- ' + d.summary + '\n'; });
          md += '\n';
        });
        await respond({ blocks: [
          { type: 'section', text: { type: 'mrkdwn', text: '*Markdown Export (' + all.rows.length + ' decisions):*' } },
          { type: 'section', text: { type: 'mrkdwn', text: '```' + md + '```' } },
        ]});
        return;
      }

      await respond('⏳ Exporting all decisions to Notion...');

      const grouped = {};
      all.rows.forEach(d => {
        if (!grouped[d.category]) grouped[d.category] = [];
        grouped[d.category].push(d);
      });

      const notionBlocks = [
        { object: 'block', type: 'heading_1', heading_1: { rich_text: [{ type: 'text', text: { content: 'DecisionIQ Export' } }] } },
        { object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'Exported: ' + new Date().toLocaleDateString() + ' · Total: ' + all.rows.length } }] } },
        { object: 'block', type: 'divider', divider: {} },
      ];

      Object.entries(grouped).forEach(([category, decisions]) => {
        notionBlocks.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: category.toUpperCase() } }] } });
        decisions.forEach(d => {
          notionBlocks.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: [{ type: 'text', text: { content: d.summary + ' (' + new Date(d.created_at).toLocaleDateString() + ')' } }] } });
        });
      });

      await notion.pages.create({
        parent: { database_id: process.env.NOTION_DATABASE_ID },
        properties: {
          Summary: { title: [{ text: { content: 'Decision Export ' + new Date().toLocaleDateString() } }] },
          Category: { select: { name: 'general' } },
          Date: { date: { start: new Date().toISOString().split('T')[0] } },
          'Decided By': { rich_text: [{ text: { content: 'Full Export' } }] },
        },
        children: notionBlocks,
      });

      await respond({ blocks: [{ type: 'section', text: { type: 'mrkdwn', text: '*✅ Export complete!* ' + all.rows.length + ' decisions exported to Notion.' } }] });
      break;
    }
    default:
      await respond('Try `/decide recall <topic>` or `/decide digest` or `/decide export` or `/decide help`');
  }
});

app.event('app_home_opened', async ({ event, client }) => {
  if (event.tab !== 'home') return;

  try {
    const workspaceId = event.view?.team_id || event.team_id || 'default';
    const recent = await pool.query('SELECT * FROM decisions WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 8', [workspaceId]);
    const stats = await pool.query('SELECT COUNT(*) as total FROM decisions WHERE workspace_id = $1', [workspaceId]);
    const weekStats = await pool.query("SELECT COUNT(*) as week FROM decisions WHERE workspace_id = $1 AND created_at > NOW() - INTERVAL '7 days'", [workspaceId]);
    const catStats = await pool.query('SELECT category, COUNT(*) as count FROM decisions WHERE workspace_id = $1 GROUP BY category ORDER BY count DESC LIMIT 1', [workspaceId]);

    const total = parseInt(stats.rows[0].total);
    const thisWeek = weekStats.rows[0].week;
    const topCat = catStats.rows[0] ? catStats.rows[0].category : 'N/A';
    const isFirstTime = total === 0;

    const onboardingBlocks = isFirstTime ? [
      { type: 'section', text: { type: 'mrkdwn', text: '*👋 Welcome to DecisionIQ!*\nI automatically capture decisions made in your Slack channels so they are never lost.' } },
      { type: 'section', text: { type: 'mrkdwn', text: '*Getting started:*\n*1.* Invite me to a channel: `/invite @DecisionIQ`\n*2.* I will detect decisions and ask you to confirm\n*3.* Use `/decide recall <topic>` to find past decisions' } },
      { type: 'divider' },
    ] : [];

    const decisionBlocks = recent.rows.length === 0
      ? [{ type: 'section', text: { type: 'mrkdwn', text: '_No decisions yet. Invite me to a channel and start deciding!_' } }]
      : recent.rows.map(d => ({
          type: 'section',
          text: { type: 'mrkdwn', text: `📋 *${d.summary}*\n<#${d.channel_id}> · ${new Date(d.created_at).toLocaleDateString()} · ${d.category}` }
        }));

    await client.views.publish({
      user_id: event.user,
      view: {
        type: 'home',
        blocks: [
          ...onboardingBlocks,
          { type: 'header', text: { type: 'plain_text', text: '🧠 DecisionIQ Dashboard', emoji: true } },
          { type: 'section', fields: [
            { type: 'mrkdwn', text: `*Total Decisions*\n📋 ${total}` },
            { type: 'mrkdwn', text: `*This Week*\n📈 ${thisWeek}` },
            { type: 'mrkdwn', text: `*Top Category*\n🏷️ ${topCat}` },
          ]},
          { type: 'divider' },
          { type: 'section', text: { type: 'mrkdwn', text: '*⚡ Quick Actions*' } },
          { type: 'actions', elements: [
            { type: 'button', text: { type: 'plain_text', text: '🔍 Search Decisions', emoji: true }, action_id: 'home_search', style: 'primary' },
          ]},
          { type: 'divider' },
          { type: 'section', text: { type: 'mrkdwn', text: '*🔎 Filter by Category*' } },
          { type: 'actions', elements: [
            { type: 'button', text: { type: 'plain_text', text: '🏗️ Architecture', emoji: true }, action_id: 'filter_architecture', value: 'architecture' },
            { type: 'button', text: { type: 'plain_text', text: '📦 Product', emoji: true }, action_id: 'filter_product', value: 'product' },
            { type: 'button', text: { type: 'plain_text', text: '⚙️ Process', emoji: true }, action_id: 'filter_process', value: 'process' },
            { type: 'button', text: { type: 'plain_text', text: '👥 People', emoji: true }, action_id: 'filter_people', value: 'people' },
          ]},
          { type: 'divider' },
          { type: 'section', text: { type: 'mrkdwn', text: '*🕐 Recent Decisions*' } },
          ...decisionBlocks,
          { type: 'divider' },
          { type: 'context', elements: [{ type: 'mrkdwn', text: '🧠 *DecisionIQ* — Use `/decide recall <topic>` to search decisions' }] },
        ],
      },
    });
  } catch (err) {
    console.error('App Home error:', err.message);
  }
});

app.action('home_search', async ({ ack, body, client }) => {
  await ack();
  await client.views.open({
    trigger_id: body.trigger_id,
    view: {
      type: 'modal',
      callback_id: 'search_modal',
      title: { type: 'plain_text', text: '🔍 Search Decisions' },
      submit: { type: 'plain_text', text: 'Search' },
      close: { type: 'plain_text', text: 'Cancel' },
      blocks: [
        {
          type: 'input',
          block_id: 'search_block',
          label: { type: 'plain_text', text: 'Topic or keyword' },
          element: { type: 'plain_text_input', action_id: 'search_input', placeholder: { type: 'plain_text', text: 'e.g. database, frontend, budget' } },
        },
      ],
    },
  });
});

app.view('search_modal', async ({ ack, body, view, client }) => {
  await ack();
  const query = view.state.values.search_block.search_input.value;
  const workspaceId = body.team?.id || body.view?.team_id || 'default';
  const results = await pool.query(
    'SELECT * FROM decisions WHERE workspace_id = $1 AND summary ILIKE $2 ORDER BY created_at DESC LIMIT 5',
    [workspaceId, `%${query}%`]
  );

  const text = results.rows.length === 0
    ? `No decisions found for "${query}".`
    : results.rows.map(d => `• *${d.summary}*\n  ${new Date(d.created_at).toLocaleDateString()} · ${d.category}`).join('\n\n');

  await client.chat.postMessage({
    channel: body.user.id,
    text: `🔍 *Results for "${query}"*\n${text}`,
  });
});

app.view('manual_log_submit', async ({ ack, body, view, client }) => {
  await ack();
  const meta = JSON.parse(view.private_metadata);
  const summary = view.state.values.summary_block.summary.value;
  const category = view.state.values.category_block.category.selected_option.value;
  const rationale = view.state.values.rationale_block?.rationale?.value || null;
  const tagsRaw = view.state.values.tags_block?.tags?.value || '';
  const tags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : [];

  await pool.query(
    `INSERT INTO decisions (workspace_id, channel_id, summary, decided_by, category, full_context, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [meta.workspace_id, meta.channel_id, summary, [meta.user], category, rationale, tags]
  );

  let userName = meta.user;
  try {
    const userInfo = await client.users.info({ user: meta.user });
    userName = userInfo.user.profile.real_name || userInfo.user.name || meta.user;
  } catch (err) {}
  await syncToNotion(summary, category, [userName]);

  await client.chat.postMessage({
    channel: meta.user,
    text: `✅ *Decision logged!*\n_${summary}_ · ${category}`,
  });
});

// Add link to decision
app.action('add_decision_link', async ({ ack, body, client }) => {
  await ack();
  const decisionId = body.actions[0].value;
  await client.views.open({
    trigger_id: body.trigger_id,
    view: {
      type: 'modal',
      callback_id: 'add_link_submit',
      private_metadata: decisionId,
      title: { type: 'plain_text', text: '🔗 Link External Ticket' },
      submit: { type: 'plain_text', text: 'Save Link' },
      close: { type: 'plain_text', text: 'Cancel' },
      blocks: [
        {
          type: 'input',
          block_id: 'tool_block',
          label: { type: 'plain_text', text: 'Tool' },
          element: {
            type: 'static_select',
            action_id: 'tool',
            initial_option: { text: { type: 'plain_text', text: 'Notion' }, value: 'notion' },
            options: [
              { text: { type: 'plain_text', text: 'Notion' }, value: 'notion' },
              { text: { type: 'plain_text', text: 'Jira' }, value: 'jira' },
              { text: { type: 'plain_text', text: 'Linear' }, value: 'linear' },
              { text: { type: 'plain_text', text: 'GitHub' }, value: 'github' },
              { text: { type: 'plain_text', text: 'Other' }, value: 'other' },
            ],
          },
        },
        {
          type: 'input',
          block_id: 'url_block',
          label: { type: 'plain_text', text: 'URL' },
          element: { type: 'plain_text_input', action_id: 'url', placeholder: { type: 'plain_text', text: 'https://...' } },
        },
        {
          type: 'input',
          block_id: 'title_block',
          optional: true,
          label: { type: 'plain_text', text: 'Title (optional)' },
          element: { type: 'plain_text_input', action_id: 'title', placeholder: { type: 'plain_text', text: 'e.g. ARCH-142 or Design Doc' } },
        },
      ],
    },
  });
});

app.view('add_link_submit', async ({ ack, body, view }) => {
  await ack();
  const decisionId = view.private_metadata;
  const tool = view.state.values.tool_block.tool.selected_option.value;
  const url = view.state.values.url_block.url.value;
  const title = view.state.values.title_block?.title?.value || null;

  await pool.query(
    `INSERT INTO decision_links (decision_id, external_tool, external_url, title) VALUES ($1, $2, $3, $4)`,
    [decisionId, tool, url, title]
  );
  console.log(`🔗 Link added to decision ${decisionId}: ${url}`);
});

// Handle category filter buttons on App Home
['architecture', 'product', 'process', 'people', 'budget', 'general'].forEach(category => {
  app.action('filter_' + category, async ({ ack, body, client }) => {
    await ack();
    const workspaceId = body.team?.id || 'default';

    const filtered = await pool.query(
      'SELECT * FROM decisions WHERE workspace_id = $1 AND category = $2 ORDER BY created_at DESC LIMIT 10',
      [workspaceId, category]
    );

    const decisionBlocks = filtered.rows.length === 0
      ? [{ type: 'section', text: { type: 'mrkdwn', text: `_No ${category} decisions yet._` } }]
      : filtered.rows.map(d => ({
          type: 'section',
          text: { type: 'mrkdwn', text: `📋 *${d.summary}*\n<#${d.channel_id}> · ${new Date(d.created_at).toLocaleDateString()}${d.tags && d.tags.length ? ' · 🏷️ ' + d.tags.join(', ') : ''}` }
        }));

    await client.views.publish({
      user_id: body.user.id,
      view: {
        type: 'home',
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: `🔎 ${category.charAt(0).toUpperCase() + category.slice(1)} Decisions`, emoji: true } },
          { type: 'section', text: { type: 'mrkdwn', text: `Showing *${filtered.rows.length}* ${category} decisions` } },
          { type: 'actions', elements: [
            { type: 'button', text: { type: 'plain_text', text: '← Back to Dashboard', emoji: true }, action_id: 'home_back', style: 'primary' },
          ]},
          { type: 'divider' },
          ...decisionBlocks,
        ],
      },
    });
  });
});

// Back button on filtered view
app.action('home_back', async ({ ack, body, client }) => {
  await ack();
  // Re-trigger home by publishing a loading view — user can click Home tab to refresh
  await client.views.publish({
    user_id: body.user.id,
    view: {
      type: 'home',
      blocks: [
        { type: 'section', text: { type: 'mrkdwn', text: '_Loading dashboard... click the Home tab to refresh._' } },
      ],
    },
  });
});

// Scheduled digest — runs every Monday at 9am
// Sends a DM to all users who have logged decisions in the past week
async function sendWeeklyDigests() {
  console.log('📬 Running weekly digest...');
  try {
    const decisions = await pool.query(
      `SELECT DISTINCT unnest(decided_by) as user_id, workspace_id FROM decisions
       WHERE created_at > NOW() - INTERVAL '7 days'`
    );

    const userWorkspaces = {};
    decisions.rows.forEach(r => {
      if (!userWorkspaces[r.user_id]) userWorkspaces[r.user_id] = r.workspace_id;
    });

    for (const [userId, workspaceId] of Object.entries(userWorkspaces)) {
      const userDecisions = await pool.query(
        `SELECT * FROM decisions
         WHERE workspace_id = $1 AND created_at > NOW() - INTERVAL '7 days'
         ORDER BY created_at DESC`,
        [workspaceId]
      );

      if (userDecisions.rows.length === 0) continue;

      const lines = userDecisions.rows.map((d, i) =>
        `${i + 1}. *${d.summary}*\n   _${new Date(d.created_at).toLocaleDateString()} · ${d.category}_`
      ).join('\n\n');

      await app.client.chat.postMessage({
        channel: userId,
        text: `📋 Weekly Decision Digest`,
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: '📋 Weekly Decision Digest', emoji: true } },
          { type: 'section', text: { type: 'mrkdwn', text: `Here's what your team decided this week:` } },
          { type: 'section', text: { type: 'mrkdwn', text: lines } },
          { type: 'context', elements: [{ type: 'mrkdwn', text: `Total: *${userDecisions.rows.length}* decisions · Use \`/decide recall <topic>\` to search` }] },
        ],
      });
      console.log(`📬 Digest sent to ${userId}`);
    }
  } catch (err) {
    console.error('Digest error:', err.message);
  }
}

// Run every Monday at 9:00 AM
cron.schedule('0 9 * * 1', sendWeeklyDigests, { timezone: 'Asia/Kolkata' });
console.log('⏰ Weekly digest scheduled for Mondays at 9am IST');

(async () => {
  await connectDB();
  await createTables();
  await app.start();
  try {
    const authResult = await app.client.auth.test();
    botUserId = authResult.user_id;
    console.log('🤖 Bot user ID:', botUserId);
  } catch (err) {
    console.error('Could not get bot user ID:', err.message);
  }
  console.log('⚡ DecisionIQ is running!');
})();

// HTTP server for OAuth redirect and health check
const express = require('express');
const httpApp = express();
const HTTP_PORT = process.env.PORT || 3000;

httpApp.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'DecisionIQ' });
});

httpApp.get('/slack/oauth_redirect', (req, res) => {
  res.send('<html><body style="font-family:sans-serif;text-align:center;padding:50px"><h1>🧠 DecisionIQ</h1><p>Thanks for installing DecisionIQ!</p><p>Open Slack and type <code>/decide help</code> to get started.</p></body></html>');
});

httpApp.get('/', (req, res) => {
  res.send('<html><body style="font-family:sans-serif;text-align:center;padding:50px"><h1>🧠 DecisionIQ</h1><p>Intelligent Decision Capture Agent for Slack</p><p><a href="https://github.com/nobelchowdary/slack-agent">View on GitHub</a></p></body></html>');
});

httpApp.listen(HTTP_PORT, () => {
  console.log("🌐 HTTP server running on port " + HTTP_PORT);
});
