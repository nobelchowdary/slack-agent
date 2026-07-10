require('dotenv').config();
const { App } = require('@slack/bolt');
const { Pool } = require('pg');
const Anthropic = require('@anthropic-ai/sdk');
const { Client } = require('@notionhq/client');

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
  await pool.query(`
    CREATE TABLE IF NOT EXISTS decisions (
      id SERIAL PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      decided_by TEXT[],
      category TEXT DEFAULT 'general',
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

async function detectDecision(messageText) {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 300,
    messages: [{
      role: 'user',
      content: `Analyze this Slack message and determine if a decision was made.

Message: "${messageText}"

Reply in this exact JSON format only, no other text:
{
  "is_decision": true or false,
  "confidence": 0.0 to 1.0,
  "summary": "one sentence summary of the decision, or null if not a decision",
  "category": "architecture|product|process|people|budget|general or null"
}

Decision indicators: "we decided", "let's go with", "agreed", "we will", "going with", "the plan is", "we'll use", "decided to".`
    }]
  });
  let text = response.content[0].text.trim();
  text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  return JSON.parse(text);
}

async function extractTopics(messageText) {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 100,
    messages: [{
      role: 'user',
      content: `Extract 2-3 key topics from this message as a JSON array of short keyword strings. Reply with JSON array only, no other text.

Message: "${messageText}"

Example reply: ["database", "postgresql", "backend"]`
    }]
  });
  let text = response.content[0].text.trim();
  text = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  return JSON.parse(text);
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
    const result = await detectDecision(message.text);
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
              value: JSON.stringify({ summary: result.summary, category: result.category, channel: message.channel, user: message.user }),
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
      const topics = await extractTopics(message.text);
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
    `INSERT INTO decisions (workspace_id, channel_id, summary, decided_by, category) VALUES ($1, $2, $3, $4, $5)`,
    [body.team.id, data.channel, data.summary, [data.user], data.category]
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

app.command('/decide', async ({ command, ack, respond }) => {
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
      const results = await pool.query(
        `SELECT * FROM decisions WHERE summary ILIKE $1 ORDER BY created_at DESC LIMIT 5`,
        [`%${topic}%`]
      );
      if (results.rows.length === 0) { await respond(`No decisions found about *"${topic}"*.`); return; }
      await respond({
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: `🔍 Decisions about "${topic}"`, emoji: true } },
          ...results.rows.map(d => ({
            type: 'section',
            text: { type: 'mrkdwn', text: `• *${d.summary}*\n  _${new Date(d.created_at).toLocaleDateString()} · ${d.category}_` },
          })),
        ],
      });
      break;
    }
    case 'dbtest': {
      const count = await pool.query('SELECT COUNT(*) FROM decisions');
      await respond(`✅ Database working! Total decisions stored: *${count.rows[0].count}*`);
      break;
    }
    case 'digest': {
      const decisions = await pool.query(
        "SELECT * FROM decisions WHERE created_at > NOW() - INTERVAL '7 days' ORDER BY created_at DESC"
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
      await respond('⏳ Exporting all decisions to Notion...');
      const all = await pool.query('SELECT * FROM decisions ORDER BY category, created_at DESC');
      if (all.rows.length === 0) { await respond('No decisions to export yet!'); return; }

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
    const recent = await pool.query('SELECT * FROM decisions ORDER BY created_at DESC LIMIT 8');
    const stats = await pool.query('SELECT COUNT(*) as total FROM decisions');
    const weekStats = await pool.query("SELECT COUNT(*) as week FROM decisions WHERE created_at > NOW() - INTERVAL '7 days'");
    const catStats = await pool.query('SELECT category, COUNT(*) as count FROM decisions GROUP BY category ORDER BY count DESC LIMIT 1');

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
  const results = await pool.query(
    'SELECT * FROM decisions WHERE summary ILIKE $1 ORDER BY created_at DESC LIMIT 5',
    [`%${query}%`]
  );

  const text = results.rows.length === 0
    ? `No decisions found for "${query}".`
    : results.rows.map(d => `• *${d.summary}*\n  ${new Date(d.created_at).toLocaleDateString()} · ${d.category}`).join('\n\n');

  await client.chat.postMessage({
    channel: body.user.id,
    text: `🔍 *Results for "${query}"*\n${text}`,
  });
});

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
