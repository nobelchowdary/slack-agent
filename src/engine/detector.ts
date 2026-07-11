import Anthropic from "@anthropic-ai/sdk";
import { config } from "../utils/config.js";
import { withFallback, withRetry } from "../utils/retry.js";
import { normalizeCategory } from "./categorizer.js";

// Plan originally specced OpenAI GPT-4o; this build intentionally uses Claude
// (Sonnet 5) for detection + summarization instead. Same JSON-schema contract,
// swappable behind this module if that needs to be revisited.
const anthropic = config.anthropicApiKey ? new Anthropic({ apiKey: config.anthropicApiKey }) : null;

export interface DetectionInput {
  messages: { user: string; text: string; ts: string }[];
}

export interface DetectionResult {
  isDecision: boolean;
  summary: string;
  reason: string | null;
  participants: string[];
  category: string;
  confidence: number;
  source: "llm" | "keyword-fallback";
}

const DECISION_KEYWORDS = [
  "we decided",
  "we'll go with",
  "we will go with",
  "let's go with",
  "the plan is",
  "agreed:",
  "we agreed",
  "final decision",
  "going with",
  "decision:",
];

const SYSTEM_PROMPT = `You analyze Slack conversation snippets to detect decisions.
A decision is an explicit choice, agreement, or consensus reached by the participants
(e.g. "we decided X over Y", "let's go with X", "agreed: X", implicit consensus).
Respond with strict JSON only, matching this shape:
{"isDecision": boolean, "summary": string, "reason": string|null, "category": "Architecture"|"Product"|"Process"|"People"|"Budget"|"Uncategorized", "confidence": number (0-1)}
If no decision is present, set isDecision false and leave other fields empty/best-effort.`;

/** Cheap heuristic used when the LLM call fails or times out, so detection never goes fully dark. */
function keywordFallback(input: DetectionInput): DetectionResult {
  const text = input.messages.map((m) => m.text).join("\n");
  const lower = text.toLowerCase();
  const hit = DECISION_KEYWORDS.find((k) => lower.includes(k));
  const participants = [...new Set(input.messages.map((m) => m.user))];
  return {
    isDecision: Boolean(hit),
    summary: hit ? text.slice(0, 280) : "",
    reason: null,
    participants,
    category: "Uncategorized",
    confidence: hit ? 0.5 : 0,
    source: "keyword-fallback",
  };
}

export async function detectDecision(input: DetectionInput): Promise<DetectionResult> {
  const participants = [...new Set(input.messages.map((m) => m.user))];

  if (!anthropic) {
    return keywordFallback(input);
  }

  return withFallback<DetectionResult>(
    async () => {
      const response = await withRetry(
        () =>
          anthropic.messages.create({
            model: config.anthropicModel,
            max_tokens: 512,
            system: SYSTEM_PROMPT,
            messages: [
              {
                role: "user",
                content: input.messages.map((m) => `<${m.user}> ${m.text}`).join("\n"),
              },
            ],
          }),
        { label: "anthropic.detectDecision", attempts: 3 },
      );

      const block = response.content.find((c) => c.type === "text");
      if (!block || block.type !== "text") throw new Error("no text content in response");
      const parsed = JSON.parse(extractJson(block.text));

      return {
        isDecision: Boolean(parsed.isDecision),
        summary: parsed.summary ?? "",
        reason: parsed.reason ?? null,
        participants,
        category: normalizeCategory(parsed.category),
        confidence: typeof parsed.confidence === "number" ? parsed.confidence : 0.5,
        source: "llm" as const,
      };
    },
    (err) => {
      console.warn("[detector] LLM detection failed, falling back to keyword match:", (err as Error)?.message);
      return keywordFallback(input);
    },
    12_000,
  );
}

function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("no JSON object found in LLM response");
  return text.slice(start, end + 1);
}
