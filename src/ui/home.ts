import { getDecisionStats, getRecentDecisions, type Decision } from "../db/queries.js";
import { buildDecisionCard } from "./blocks.js";

export interface HomeFilters {
  channelId?: string;
  participant?: string;
  category?: string;
  since?: Date;
}

export async function buildHomeView(teamId: string, userId: string, filters: HomeFilters = {}) {
  const [decisions, stats] = await Promise.all([
    getRecentDecisions({ teamId, ...filters, limit: 15 }),
    getDecisionStats(teamId),
  ]);

  const blocks: any[] = [
    { type: "header", text: { type: "plain_text", text: "DecisionIQ" } },
    {
      type: "actions",
      block_id: "home_filters",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Catch me up" },
          action_id: "catch_me_up",
          style: "primary",
        },
        {
          type: "channels_select",
          action_id: "filter_channel",
          placeholder: { type: "plain_text", text: "Filter by channel" },
        },
        {
          type: "static_select",
          action_id: "filter_category",
          placeholder: { type: "plain_text", text: "Filter by category" },
          options: ["Architecture", "Product", "Process", "People", "Budget", "Uncategorized"].map((c) => ({
            text: { type: "plain_text", text: c },
            value: c,
          })),
        },
        {
          type: "users_select",
          action_id: "filter_participant",
          placeholder: { type: "plain_text", text: "Filter by participant" },
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Settings" },
          action_id: "open_settings",
        },
      ],
    },
    { type: "divider" },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*${stats.total} decisions logged* · Top categories: ${stats.byCategory
          .slice(0, 3)
          .map((c) => `${c.category} (${c.count})`)
          .join(", ") || "none yet"}`,
      },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `Top decision-makers: ${stats.topDecisionMakers
            .slice(0, 5)
            .map((p) => `<@${p.participant}> (${p.count})`)
            .join(", ") || "none yet"}`,
        },
      ],
    },
    { type: "divider" },
  ];

  if (decisions.length === 0) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: "_No decisions match the current filters._" } });
  } else {
    for (const d of decisions) {
      blocks.push(buildDecisionCard(d));
    }
  }

  return { type: "home" as const, blocks };
}

export function summarizeCatchMeUp(decisions: Decision[]): string {
  if (decisions.length === 0) return "No decisions logged in that window yet.";
  const byCategory = new Map<string, number>();
  for (const d of decisions) byCategory.set(d.category, (byCategory.get(d.category) ?? 0) + 1);
  const summaryLines = decisions.slice(0, 10).map((d) => `• ${d.summary} (${new Date(d.created_at).toLocaleDateString()})`);
  const catLine = [...byCategory.entries()].map(([c, n]) => `${c}: ${n}`).join(", ");
  return `*${decisions.length} decisions* — ${catLine}\n\n${summaryLines.join("\n")}`;
}
