import { config } from "../utils/config.js";
import { withRetry } from "../utils/retry.js";
import type { Decision } from "../db/queries.js";

const NOTION_VERSION = "2022-06-28";

export function isNotionConfigured(): boolean {
  return Boolean(config.notion.apiKey && config.notion.databaseId);
}

/** Creates a page in the configured Notion database for a decision (used by `/decide export` and sync). */
export async function syncDecisionToNotion(decision: Decision): Promise<{ id: string; url: string }> {
  if (!isNotionConfigured()) {
    throw new Error("Notion is not configured (NOTION_API_KEY / NOTION_DATABASE_ID)");
  }

  const response = await withRetry(
    () =>
      fetch("https://api.notion.com/v1/pages", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.notion.apiKey}`,
          "Notion-Version": NOTION_VERSION,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          parent: { database_id: config.notion.databaseId },
          properties: {
            Name: { title: [{ text: { content: decision.summary } }] },
            Category: { select: { name: decision.category } },
            Channel: { rich_text: [{ text: { content: decision.channel_id } }] },
            "Decided At": { date: { start: decision.created_at } },
          },
          children: decision.full_context
            ? [{ object: "block", type: "paragraph", paragraph: { rich_text: [{ text: { content: decision.full_context.slice(0, 2000) } }] } }]
            : [],
        }),
      }),
    { label: "notion.createPage" },
  );

  if (!response.ok) {
    throw new Error(`Notion sync failed: ${response.status} ${await response.text()}`);
  }
  const json = (await response.json()) as { id: string; url: string };
  return { id: json.id, url: json.url };
}

export async function exportDecisionsToNotion(decisions: Decision[]): Promise<{ id: string; url: string }[]> {
  const results = [];
  for (const decision of decisions) {
    results.push(await syncDecisionToNotion(decision));
  }
  return results;
}
