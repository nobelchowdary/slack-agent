import type { App } from "@slack/bolt";
import { insertDecision, getRecentDecisions, getUserSettings } from "../db/queries.js";
import { scoreRelevantDecisions } from "../engine/scorer.js";
import { normalizeCategory, normalizeTags } from "../engine/categorizer.js";
import { buildDecisionCard } from "../ui/blocks.js";
import { exportDecisionsToNotion, isNotionConfigured } from "../integrations/notion.js";
import { toCsv } from "../utils/csv.js";
import { buildDigestForUser } from "../digest/scheduler.js";

export function registerDecideCommand(app: App) {
  app.command("/decide", async ({ command, ack, client, context }) => {
    await ack();
    const teamId = context.teamId ?? "unknown";
    const [sub, ...rest] = command.text.trim().split(/\s+/);
    const arg = rest.join(" ").trim();

    switch (sub) {
      case "log": {
        if (!arg) {
          await client.chat.postEphemeral({
            channel: command.channel_id,
            user: command.user_id,
            text: "Usage: `/decide log <summary>`",
          });
          return;
        }
        const decision = await insertDecision({
          teamId,
          channelId: command.channel_id,
          summary: arg,
          participants: [command.user_id],
          decidedBy: command.user_id,
          category: normalizeCategory(undefined),
          tags: [],
          status: "confirmed",
        });
        await client.chat.postMessage({
          channel: command.channel_id,
          text: `Logged decision: ${decision.summary}`,
        });
        return;
      }

      case "recall": {
        if (!arg) {
          await client.chat.postEphemeral({ channel: command.channel_id, user: command.user_id, text: "Usage: `/decide recall <topic>`" });
          return;
        }
        const results = await scoreRelevantDecisions(teamId, arg, 5);
        await client.chat.postEphemeral({
          channel: command.channel_id,
          user: command.user_id,
          text: results.length ? `Found ${results.length} decision(s) about "${arg}"` : `No decisions found about "${arg}"`,
          blocks: results.length
            ? [{ type: "section", text: { type: "mrkdwn", text: `*Decisions about "${arg}"*` } }, ...results.map((d) => buildDecisionCard(d))]
            : undefined,
        });
        return;
      }

      case "digest": {
        const settings = await getUserSettings(command.user_id);
        const text = await buildDigestForUser(teamId, command.user_id, settings?.timezone ?? "UTC");
        await client.chat.postEphemeral({ channel: command.channel_id, user: command.user_id, text });
        return;
      }

      case "export": {
        const format = arg.toLowerCase() || (isNotionConfigured() ? "notion" : "csv");
        const decisions = await getRecentDecisions({ teamId, limit: 200 });

        if (format === "notion") {
          if (!isNotionConfigured()) {
            await client.chat.postEphemeral({ channel: command.channel_id, user: command.user_id, text: "Notion isn't configured. Try `/decide export csv` or `/decide export markdown`." });
            return;
          }
          const pages = await exportDecisionsToNotion(decisions);
          await client.chat.postEphemeral({ channel: command.channel_id, user: command.user_id, text: `Exported ${pages.length} decisions to Notion.` });
          return;
        }

        if (format === "csv") {
          const csv = toCsv(decisions.map((d) => ({ ...d, participants: d.participants, tags: d.tags })));
          await client.files.uploadV2({
            channel_id: command.channel_id,
            filename: "decisions.csv",
            content: csv,
            title: "Decision export (CSV)",
          });
          return;
        }

        if (format === "markdown" || format === "md") {
          const md = decisions
            .map((d) => `## ${d.summary}\n- Channel: <#${d.channel_id}>\n- Category: ${d.category}\n- Date: ${d.created_at}\n${d.full_context ? `\n${d.full_context}\n` : ""}`)
            .join("\n\n");
          await client.files.uploadV2({
            channel_id: command.channel_id,
            filename: "decisions.md",
            content: md,
            title: "Decision export (Markdown)",
          });
          return;
        }

        await client.chat.postEphemeral({ channel: command.channel_id, user: command.user_id, text: "Usage: `/decide export [notion|csv|markdown]`" });
        return;
      }

      default:
        await client.chat.postEphemeral({
          channel: command.channel_id,
          user: command.user_id,
          text: "Usage: `/decide log <summary>` · `/decide recall <topic>` · `/decide digest` · `/decide export [notion|csv|markdown]`",
        });
    }
  });
}
