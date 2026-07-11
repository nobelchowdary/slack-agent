export const PRESET_CATEGORIES = ["Architecture", "Product", "Process", "People", "Budget"] as const;
export type PresetCategory = (typeof PRESET_CATEGORIES)[number];

/**
 * Categories are preset for consistent analytics, but tags are free-form —
 * users aren't limited to a fixed taxonomy for `/decide log` or the edit modal.
 */
export function normalizeCategory(input: string | undefined | null): string {
  if (!input) return "Uncategorized";
  const match = PRESET_CATEGORIES.find((c) => c.toLowerCase() === input.trim().toLowerCase());
  return match ?? input.trim();
}

export function normalizeTags(input: string[] | string | undefined | null): string[] {
  if (!input) return [];
  const raw = Array.isArray(input) ? input : input.split(",");
  return [...new Set(raw.map((t) => t.trim().toLowerCase().replace(/\s+/g, "-")).filter(Boolean))];
}
