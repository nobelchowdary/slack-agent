import type { Decision } from "../db/queries.js";

export function buildDecisionDetectedBlocks(candidateId: string, summary: string, channelId: string, participants: string[]) {
  return [
    { type: "section", text: { type: "mrkdwn", text: `*Decision Detected*\n\n>${summary}` } },
    {
      type: "context",
      elements: [
        { type: "mrkdwn", text: `Channel: <#${channelId}>` },
        { type: "mrkdwn", text: `Participants: ${participants.map((p) => `<@${p}>`).join(", ") || "unknown"}` },
      ],
    },
    {
      type: "actions",
      block_id: `decision_actions_${candidateId}`,
      elements: [
        { type: "button", text: { type: "plain_text", text: "Log Decision" }, style: "primary", action_id: "log_decision", value: candidateId },
        { type: "button", text: { type: "plain_text", text: "Edit" }, action_id: "edit_decision", value: candidateId },
        { type: "button", text: { type: "plain_text", text: "Not a Decision" }, style: "danger", action_id: "dismiss_decision", value: candidateId },
      ],
    },
  ];
}

export function buildRelatedDecisionBlocks(decision: Decision, links: { external_tool: string; url: string; status: string }[]) {
  const date = new Date(decision.created_at).toLocaleDateString();
  const linkLines = links.map((l) => `Linked: <${l.url}|${l.external_tool.toUpperCase()}> (${l.status})`);
  return [
    { type: "section", text: { type: "mrkdwn", text: `*Related Decision Found*\n\nOn ${date}, the team decided:\n>${decision.summary}` } },
    {
      type: "context",
      elements: [
        { type: "mrkdwn", text: `Decided by: ${decision.participants.map((p) => `<@${p}>`).join(", ") || "unknown"}` },
        ...(decision.reason ? [{ type: "mrkdwn", text: `Reason: ${decision.reason}` }] : []),
        ...linkLines.map((text) => ({ type: "mrkdwn", text })),
      ],
    },
    {
      type: "actions",
      elements: [
        { type: "button", text: { type: "plain_text", text: "View Full Context" }, action_id: "view_decision", value: decision.id },
        ...(decision.thread_ts
          ? [{ type: "button", text: { type: "plain_text", text: "View Thread" }, action_id: "view_thread", value: `${decision.channel_id}:${decision.thread_ts}` }]
          : []),
      ],
    },
  ];
}

export function buildDecisionCard(decision: Decision) {
  const date = new Date(decision.created_at).toLocaleDateString();
  return {
    type: "section",
    text: {
      type: "mrkdwn",
      text: `*${decision.summary}*\n${date} · <#${decision.channel_id}> · _${decision.category}_${decision.tags.length ? ` · ${decision.tags.map((t) => `\`${t}\``).join(" ")}` : ""}`,
    },
  };
}
