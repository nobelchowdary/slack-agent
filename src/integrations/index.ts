import { insertDecisionLink } from "../db/queries.js";
import { linearIntegration } from "./linear.js";
import { jiraIntegration } from "./jira.js";
import { githubIntegration } from "./github.js";
import type { TicketIntegration } from "./types.js";

export const ticketIntegrations: TicketIntegration[] = [linearIntegration, jiraIntegration, githubIntegration];

export function configuredTicketIntegrations(): TicketIntegration[] {
  return ticketIntegrations.filter((i) => i.isConfigured());
}

/** Decision-to-ticket linking: create a ticket in `tool` and persist the link. */
export async function createTicketForDecision(
  decisionId: string,
  tool: "linear" | "jira" | "github",
  title: string,
  description: string,
) {
  const integration = ticketIntegrations.find((i) => i.name === tool);
  if (!integration || !integration.isConfigured()) {
    throw new Error(`Integration "${tool}" is not configured`);
  }
  const ticket = await integration.createLinkedTicket({ title, description });
  return insertDecisionLink({
    decisionId,
    externalTool: tool,
    externalId: ticket.externalId,
    url: ticket.url,
    status: ticket.status,
  });
}

export async function refreshLinkedTicketStatus(tool: "linear" | "jira" | "github", externalId: string) {
  const integration = ticketIntegrations.find((i) => i.name === tool);
  if (!integration) throw new Error(`Unknown integration "${tool}"`);
  return integration.getStatus(externalId);
}

export { linearIntegration, jiraIntegration, githubIntegration };
export * from "./notion.js";
