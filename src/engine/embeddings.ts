import { withFallback } from "../utils/retry.js";

// Anthropic doesn't expose an embeddings endpoint; Voyage AI is Anthropic's
// recommended embeddings partner for pgvector-backed semantic search. Set
// VOYAGE_API_KEY to enable it — without it, scorer.ts falls back to trigram
// similarity so relevance scoring degrades gracefully instead of crashing.
const VOYAGE_API_KEY = process.env.VOYAGE_API_KEY ?? "";
const VOYAGE_MODEL = process.env.VOYAGE_MODEL ?? "voyage-3.5";

export async function embed(text: string): Promise<number[] | null> {
  if (!VOYAGE_API_KEY) return null;

  return withFallback(
    async () => {
      const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${VOYAGE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ input: text, model: VOYAGE_MODEL }),
      });
      if (!res.ok) throw new Error(`voyage embeddings failed: ${res.status}`);
      const json = (await res.json()) as { data: { embedding: number[] }[] };
      return json.data[0]?.embedding ?? null;
    },
    (err) => {
      console.warn("[embeddings] falling back to null (no semantic vector):", (err as Error)?.message);
      return null;
    },
    8_000,
  );
}
