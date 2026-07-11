import { config } from "../utils/config.js";
import { withRetry } from "../utils/retry.js";
import type { TicketIntegration, TicketRef } from "./types.js";

function authHeader(): string {
  return `Basic ${Buffer.from(`${config.jira.email}:${config.jira.apiToken}`).toString("base64")}`;
}

export const jiraIntegration: TicketIntegration = {
  name: "jira",
  isConfigured: () => Boolean(config.jira.baseUrl && config.jira.email && config.jira.apiToken),

  async createLinkedTicket({ title, description }): Promise<TicketRef> {
    const response = await withRetry(
      () =>
        fetch(`${config.jira.baseUrl}/rest/api/3/issue`, {
          method: "POST",
          headers: { Authorization: authHeader(), "Content-Type": "application/json" },
          body: JSON.stringify({
            fields: {
              project: { key: process.env.JIRA_PROJECT_KEY ?? "DEC" },
              summary: title,
              description: {
                type: "doc",
                version: 1,
                content: [{ type: "paragraph", content: [{ type: "text", text: description }] }],
              },
              issuetype: { name: "Task" },
            },
          }),
        }),
      { label: "jira.createIssue" },
    );
    if (!response.ok) throw new Error(`Jira create failed: ${response.status} ${await response.text()}`);
    const json = (await response.json()) as { key: string };
    return { externalId: json.key, url: `${config.jira.baseUrl}/browse/${json.key}`, status: "To Do" };
  },

  async getStatus(externalId: string): Promise<string> {
    const response = await withRetry(
      () => fetch(`${config.jira.baseUrl}/rest/api/3/issue/${externalId}?fields=status`, { headers: { Authorization: authHeader() } }),
      { label: "jira.getIssue" },
    );
    if (!response.ok) throw new Error(`Jira status lookup failed: ${response.status}`);
    const json = (await response.json()) as { fields: { status: { name: string } } };
    return json.fields.status.name;
  },
};
