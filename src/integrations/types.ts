export interface TicketRef {
  externalId: string;
  url: string;
  status: string;
}

export interface TicketIntegration {
  name: "linear" | "jira" | "github";
  isConfigured(): boolean;
  createLinkedTicket(input: { title: string; description: string }): Promise<TicketRef>;
  getStatus(externalId: string): Promise<string>;
}
