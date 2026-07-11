import { config } from "../utils/config.js";
import { withRetry } from "../utils/retry.js";
import type { TicketIntegration, TicketRef } from "./types.js";

export const githubIntegration: TicketIntegration = {
  name: "github",
  isConfigured: () => Boolean(config.github.token && config.github.repo),

  async createLinkedTicket({ title, description }): Promise<TicketRef> {
    const response = await withRetry(
      () =>
        fetch(`https://api.github.com/repos/${config.github.repo}/issues`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.github.token}`,
            Accept: "application/vnd.github+json",
          },
          body: JSON.stringify({ title, body: description }),
        }),
      { label: "github.createIssue" },
    );
    if (!response.ok) throw new Error(`GitHub issue create failed: ${response.status} ${await response.text()}`);
    const json = (await response.json()) as { number: number; html_url: string; state: string };
    return { externalId: String(json.number), url: json.html_url, status: json.state };
  },

  async getStatus(externalId: string): Promise<string> {
    const response = await withRetry(
      () =>
        fetch(`https://api.github.com/repos/${config.github.repo}/issues/${externalId}`, {
          headers: { Authorization: `Bearer ${config.github.token}`, Accept: "application/vnd.github+json" },
        }),
      { label: "github.getIssue" },
    );
    if (!response.ok) throw new Error(`GitHub issue lookup failed: ${response.status}`);
    const json = (await response.json()) as { state: string };
    return json.state;
  },
};
