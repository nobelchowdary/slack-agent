require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');

const app = express();
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// ============================================
// MCP Server — DecisionIQ
// Exposes team decisions as a queryable API
// ============================================

// MCP manifest — tells AI tools what this server can do
app.get('/mcp', (req, res) => {
  res.json({
    name: 'DecisionIQ',
    description: 'Query your team\'s decisions captured from Slack',
    version: '1.0.0',
    tools: [
      {
        name: 'search_decisions',
        description: 'Search past team decisions by topic or keyword',
        parameters: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Topic or keyword to search for',
            },
            limit: {
              type: 'number',
              description: 'Max results to return (default 5)',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_recent_decisions',
        description: 'Get the most recent team decisions',
        parameters: {
          type: 'object',
          properties: {
            limit: {
              type: 'number',
              description: 'Number of recent decisions to return (default 10)',
            },
          },
        },
      },
      {
        name: 'get_decision_stats',
        description: 'Get statistics about team decisions',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    ],
  });
});

// MCP tool execution endpoint
app.post('/mcp/tools/:toolName', async (req, res) => {
  const { toolName } = req.params;
  const params = req.body;

  try {
    switch (toolName) {

      case 'search_decisions': {
        const { query, limit = 5 } = params;
        const result = await pool.query(
          `SELECT id, summary, category, decided_by, created_at
           FROM decisions
           WHERE summary ILIKE $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [`%${query}%`, limit]
        );
        res.json({
          tool: 'search_decisions',
          query,
          count: result.rows.length,
          decisions: result.rows.map(d => ({
            id: d.id,
            summary: d.summary,
            category: d.category,
            decided_by: d.decided_by,
            date: new Date(d.created_at).toLocaleDateString(),
          })),
        });
        break;
      }

      case 'get_recent_decisions': {
        const { limit = 10 } = params;
        const result = await pool.query(
          `SELECT id, summary, category, decided_by, created_at
           FROM decisions
           ORDER BY created_at DESC
           LIMIT $1`,
          [limit]
        );
        res.json({
          tool: 'get_recent_decisions',
          count: result.rows.length,
          decisions: result.rows.map(d => ({
            id: d.id,
            summary: d.summary,
            category: d.category,
            decided_by: d.decided_by,
            date: new Date(d.created_at).toLocaleDateString(),
          })),
        });
        break;
      }

      case 'get_decision_stats': {
        const total = await pool.query('SELECT COUNT(*) FROM decisions');
        const byCategory = await pool.query(
          `SELECT category, COUNT(*) as count
           FROM decisions
           GROUP BY category
           ORDER BY count DESC`
        );
        const thisWeek = await pool.query(
          `SELECT COUNT(*) FROM decisions
           WHERE created_at > NOW() - INTERVAL '7 days'`
        );
        res.json({
          tool: 'get_decision_stats',
          stats: {
            total: parseInt(total.rows[0].count),
            this_week: parseInt(thisWeek.rows[0].count),
            by_category: byCategory.rows.map(r => ({
              category: r.category,
              count: parseInt(r.count),
            })),
          },
        });
        break;
      }

      default:
        res.status(404).json({ error: `Unknown tool: ${toolName}` });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'DecisionIQ MCP Server' });
});

const PORT = process.env.MCP_PORT || 3001;
app.listen(PORT, () => {
  console.log(`🔌 MCP Server running on http://localhost:${PORT}`);
  console.log(`📖 Manifest: http://localhost:${PORT}/mcp`);
});
