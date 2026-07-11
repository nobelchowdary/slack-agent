import {
  getDecision,
  getDecisionStats,
  getRecentDecisions,
  insertDecision,
  searchDecisionsByKeyword,
} from "../db/queries.js";
import { scoreRelevantDecisions } from "../engine/scorer.js";
import { normalizeCategory, normalizeTags } from "../engine/categorizer.js";

export interface McpToolContext {
  teamId: string;
}

export const toolDefinitions = [
  {
    name: "search_decisions",
    description: "Semantic + keyword search over the team's logged decisions.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number", default: 10 },
      },
      required: ["query"],
    },
  },
  {
    name: "get_decision",
    description: "Fetch a single decision by id, including full context.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "get_recent_decisions",
    description: "List recent decisions, optionally filtered by channel/participant/category.",
    inputSchema: {
      type: "object",
      properties: {
        channelId: { type: "string" },
        participant: { type: "string" },
        category: { type: "string" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "log_decision",
    description: "Log a new decision.",
    inputSchema: {
      type: "object",
      properties: {
        channelId: { type: "string" },
        summary: { type: "string" },
        fullContext: { type: "string" },
        participants: { type: "array", items: { type: "string" } },
        category: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["channelId", "summary"],
    },
  },
  {
    name: "get_decision_stats",
    description: "Aggregate stats: decisions by category, top decision-makers.",
    inputSchema: { type: "object", properties: {} },
  },
] as const;

export async function callTool(name: string, args: Record<string, unknown>, ctx: McpToolContext) {
  switch (name) {
    case "search_decisions": {
      const query = String(args.query ?? "");
      const limit = Number(args.limit ?? 10);
      const scored = await scoreRelevantDecisions(ctx.teamId, query, limit);
      if (scored.length > 0) return scored;
      return searchDecisionsByKeyword(ctx.teamId, query, limit);
    }
    case "get_decision": {
      const decision = await getDecision(String(args.id));
      if (!decision || decision.team_id !== ctx.teamId) {
        throw new McpToolError(-32004, "decision not found");
      }
      return decision;
    }
    case "get_recent_decisions": {
      return getRecentDecisions({
        teamId: ctx.teamId,
        channelId: args.channelId as string | undefined,
        participant: args.participant as string | undefined,
        category: args.category as string | undefined,
        limit: Number(args.limit ?? 20),
      });
    }
    case "log_decision": {
      if (!args.channelId || !args.summary) {
        throw new McpToolError(-32602, "channelId and summary are required");
      }
      return insertDecision({
        teamId: ctx.teamId,
        channelId: String(args.channelId),
        summary: String(args.summary),
        fullContext: args.fullContext ? String(args.fullContext) : null,
        participants: Array.isArray(args.participants) ? (args.participants as string[]) : [],
        category: normalizeCategory(args.category as string | undefined),
        tags: normalizeTags(args.tags as string[] | undefined),
        status: "confirmed",
      });
    }
    case "get_decision_stats": {
      return getDecisionStats(ctx.teamId);
    }
    default:
      throw new McpToolError(-32601, `unknown tool: ${name}`);
  }
}

export class McpToolError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}
