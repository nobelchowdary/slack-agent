import cron from "node-cron";
import type { App } from "@slack/bolt";
import { config } from "../utils/config.js";
import {
  getDigestEligibleUsers,
  getLastDigestSentAt,
  getRecentDecisions,
  getWatchersForChannel,
  logDigestSent,
  type Decision,
} from "../db/queries.js";

function localHourIn(timezone: string, date = new Date()): number {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: timezone }).format(date));
  } catch {
    return date.getUTCHours();
  }
}

function isWeeklyDueDay(timezone: string, date = new Date()): boolean {
  try {
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: timezone }).format(date);
    return weekday === "Mon";
  } catch {
    return date.getUTCDay() === 1;
  }
}

/** True if the decision was posted outside a typical 9-18 local working window for the recipient — the "you might have missed this" case. */
function wasPostedOutsideLocalHours(decision: Decision, timezone: string): boolean {
  const hour = localHourIn(timezone, new Date(decision.created_at));
  return hour < 9 || hour >= 18;
}

export async function buildDigestForUser(teamId: string, userId: string, timezone: string): Promise<string> {
  const since = (await getLastDigestSentAt(userId)) ?? new Date(Date.now() - 24 * 60 * 60 * 1000);
  const decisions = await getRecentDecisions({ teamId, since, limit: 50 });
  if (decisions.length === 0) return "No new decisions since your last digest.";

  const missed = decisions.filter((d) => wasPostedOutsideLocalHours(d, timezone));
  const lines = decisions.map((d) => {
    const flag = missed.includes(d) ? " _(outside your hours)_" : "";
    return `• *${d.summary}* — <#${d.channel_id}> · ${d.category}${flag}`;
  });

  return `*Your DecisionIQ digest* (${decisions.length} decision${decisions.length === 1 ? "" : "s"})\n\n${lines.join("\n")}`;
}

/**
 * Proactive scheduled DM push (not the manual `/decide digest` pull). Runs
 * hourly; for each opted-in user, sends when their local clock matches their
 * configured digest_hour_local (and, for weekly, it's their local Monday).
 */
export function startDigestScheduler(app: App) {
  cron.schedule("0 * * * *", async () => {
    try {
      const users = await getDigestEligibleUsers();
      for (const user of users) {
        const hour = localHourIn(user.timezone);
        if (hour !== user.digest_hour_local) continue;
        if (user.digest_frequency === "weekly" && !isWeeklyDueDay(user.timezone)) continue;

        const text = await buildDigestForUser(user.team_id, user.user_id, user.timezone);
        if (text.startsWith("No new decisions")) continue;

        await app.client.chat.postMessage({ channel: user.user_id, text });
        const since = (await getLastDigestSentAt(user.user_id)) ?? new Date(Date.now() - 24 * 60 * 60 * 1000);
        const decisions = await getRecentDecisions({ teamId: user.team_id, since, limit: 50 });
        await logDigestSent(user.user_id, decisions.map((d) => d.id));
      }
    } catch (err) {
      console.error("[digest] scheduler tick failed", err);
    }
  });
  console.log("[digest] scheduler started (hourly tick, per-user timezone-aware)");
}

export async function notifyWatchersOfDecision(app: App, teamId: string, channelId: string, decision: Decision) {
  const watchers = await getWatchersForChannel(teamId, channelId);
  for (const watcher of watchers) {
    if (!watcher.notify_on_proactive) continue;
    await app.client.chat
      .postMessage({ channel: watcher.user_id, text: `New decision logged in <#${channelId}>: ${decision.summary}` })
      .catch((err) => console.warn("[digest] failed to notify watcher", watcher.user_id, err?.message));
  }
}
