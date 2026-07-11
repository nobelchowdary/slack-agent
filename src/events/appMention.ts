import type { App } from "@slack/bolt";
import { scoreRelevantDecisions } from "../engine/scorer.js";
import { searchContext } from "../search/rts.js";
import { buildDecisionCard } from "../ui/blocks.js";

export function registerAppMentionHandler(app: App) {
  app.event("app_mention", async ({ event, client, context }) => {
    const teamId = context.teamId ?? "unknown";
    const text = event.text.replace(/<@[^>]+>/g, "").trim();
    if (!text) {
      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: event.ts,
        text: "Ask me things like `what did we decide about X?` or use `/decide recall <topic>`.",
      });
      return;
    }

    const actionToken = (event as any).action_token as string | undefined;
    if (actionToken) {
      await searchContext({ client, query: text, actionToken, contextChannelId: event.channel });
    }

    const results = await scoreRelevantDecisions(teamId, text, 5);
    if (results.length === 0) {
      await client.chat.postMessage({
        channel: event.channel,
        thread_ts: event.ts,
        text: `I couldn't find a past decision about "${text}".`,
      });
      return;
    }

    await client.chat.postMessage({
      channel: event.channel,
      thread_ts: event.ts,
      text: `Found ${results.length} related decision(s)`,
      blocks: [
        { type: "section", text: { type: "mrkdwn", text: `*Related decisions for "${text}"*` } },
        ...results.map((d) => buildDecisionCard(d)),
      ],
    });
  });
}
