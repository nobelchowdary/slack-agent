import { config } from "../utils/config.js";
import { withRetry } from "../utils/retry.js";
import type { TicketIntegration, TicketRef } from "./types.js";

export const linearIntegration: TicketIntegration = {
  name: "linear",
  isConfigured: () => Boolean(config.linear.apiKey),

  async createLinkedTicket({ title, description }): Promise<TicketRef> {
    const query = `
      mutation IssueCreate($title: String!, $description: String!) {
        issueCreate(input: { title: $title, description: $description }) {
          issue { id identifier url state { name } }
        }
      }`;
    const json = await graphql(query, { title, description });
    const issue = json.data.issueCreate.issue;
    return { externalId: issue.identifier, url: issue.url, status: issue.state.name };
  },

  async getStatus(externalId: string): Promise<string> {
    const query = `
      query Issue($id: String!) {
        issue(id: $id) { state { name } }
      }`;
    const json = await graphql(query, { id: externalId });
    return json.data.issue.state.name;
  },
};

async function graphql(query: string, variables: Record<string, unknown>): Promise<any> {
  const response = await withRetry(
    () =>
      fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: {
          Authorization: config.linear.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query, variables }),
      }),
    { label: "linear.graphql" },
  );
  if (!response.ok) throw new Error(`Linear API failed: ${response.status} ${await response.text()}`);
  const json = await response.json();
  if (json.errors) throw new Error(`Linear API error: ${JSON.stringify(json.errors)}`);
  return json;
}
