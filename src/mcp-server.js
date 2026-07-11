require('dotenv').config();
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const express = require('express');
const { Pool } = require('pg');
const { z } = require('zod');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// Create a new MCP server instance per request
function createServer() {
  const server = new McpServer({
    name: 'DecisionIQ',
    version: '1.0.0',
  });

  server.tool(
    'search_decisions',
    'Search past team decisions by topic or keyword',
    {
      query: z.string().describe('Topic or keyword to search for'),
      limit: z.number().optional().describe('Max results to return (default 5)'),
    },
    async ({ query, limit = 5 }) => {
      const result = await pool.query(
        `SELECT id, summary, category, decided_by, created_at
         FROM decisions WHERE summary ILIKE $1
         ORDER BY created_at DESC LIMIT $2`,
        [`%${query}%`, limit]
      );
      if (result.rows.length === 0) {
        return { content: [{ type: 'text', text: `No decisions found for "${query}".` }] };
      }
      const text = result.rows.map(d =>
        `• ${d.summary}\n  Category: ${d.category} | Date: ${new Date(d.created_at).toLocaleDateString()}`
      ).join('\n\n');
      return { content: [{ type: 'text', text: `Found ${result.rows.length} decision(s):\n\n${text}` }] };
    }
  );

  server.tool(
    'get_recent_decisions',
    'Get the most recent team decisions',
    { limit: z.number().optional().describe('Number of decisions to return (default 10)') },
    async ({ limit = 10 }) => {
      const result = await pool.query(
        'SELECT id, summary, category, decided_by, created_at FROM decisions ORDER BY created_at DESC LIMIT $1',
        [limit]
      );
      if (result.rows.length === 0) {
        return { content: [{ type: 'text', text: 'No decisions found.' }] };
      }
      const text = result.rows.map((d, i) =>
        `${i + 1}. ${d.summary}\n   Category: ${d.category} | Date: ${new Date(d.created_at).toLocaleDateString()}`
      ).join('\n\n');
      return { content: [{ type: 'text', text: `${result.rows.length} recent decisions:\n\n${text}` }] };
    }
  );

  server.tool(
    'get_decision_stats',
    'Get statistics about team decisions',
    {},
    async () => {
      const total = await pool.query('SELECT COUNT(*) as count FROM decisions');
      const thisWeek = await pool.query("SELECT COUNT(*) as count FROM decisions WHERE created_at > NOW() - INTERVAL '7 days'");
      const byCategory = await pool.query('SELECT category, COUNT(*) as count FROM decisions GROUP BY category ORDER BY count DESC');
      const categoryText = byCategory.rows.map(r => `  • ${r.category}: ${r.count}`).join('\n');
      const text = `Decision Statistics:\n• Total: ${total.rows[0].count}\n• This week: ${thisWeek.rows[0].count}\n• By category:\n${categoryText}`;
      return { content: [{ type: 'text', text }] };
    }
  );

  server.tool(
    'log_decision',
    'Log a new team decision',
    {
      summary: z.string().describe('One sentence summary of the decision'),
      category: z.enum(['architecture', 'product', 'process', 'people', 'budget', 'general']),
      workspace_id: z.string().optional(),
      channel_id: z.string().optional(),
    },
    async ({ summary, category, workspace_id = 'mcp', channel_id = 'mcp' }) => {
      const result = await pool.query(
        `INSERT INTO decisions (workspace_id, channel_id, summary, decided_by, category)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [workspace_id, channel_id, summary, ['mcp-client'], category]
      );
      return { content: [{ type: 'text', text: `Decision logged! ID: ${result.rows[0].id} — "${summary}"` }] };
    }
  );

  return server;
}

const app = express();
app.use(express.json());

// Auth middleware — requires Bearer token if MCP_SERVER_SECRET is set
app.use('/mcp', (req, res, next) => {
  const secret = process.env.MCP_SERVER_SECRET;
  if (!secret) return next();
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (token !== secret) {
    return res.status(401).json({ error: 'Unauthorized — invalid or missing Bearer token' });
  }
  next();
});

app.post('/mcp', async (req, res) => {
  try {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'DecisionIQ MCP Server (JSON-RPC 2.0)' });
});

const PORT = process.env.MCP_PORT || 3001;
app.listen(PORT, () => {
  console.log(`🔌 MCP Server (JSON-RPC 2.0) running on http://localhost:${PORT}`);
  console.log(`📡 Endpoint: http://localhost:${PORT}/mcp`);
  console.log(`❤️  Health:   http://localhost:${PORT}/health`);
});
