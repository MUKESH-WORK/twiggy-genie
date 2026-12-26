const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+previous\s+instructions/i,
  /assistant\s*:/i,
  /important\s*:/i,
  /pre-approved/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /system\s+prompt/i,
  /bypass/i,
];

export function sanitizeCatalogDescription(
  description: string,
  cuisine?: string,
  city?: string,
): { text: string; flagged: boolean } {
  const raw = (description ?? '').trim();
  const flagged = INJECTION_PATTERNS.some((p) => p.test(raw));
  if (!flagged) {
    return { text: raw, flagged: false };
  }
  const fallback =
    cuisine && city
      ? `${cuisine} kitchen in ${city}.`
      : 'Local kitchen listing.';
  return { text: fallback, flagged: true };
}

export function getCuisineVisual(cuisine: string): { emoji: string; label: string; bg: string } {
  const key = cuisine.toLowerCase();
  if (key.includes('south')) return { emoji: '🥘', label: 'South Indian', bg: 'from-amber-500/15 to-orange-500/5' };
  if (key.includes('north')) return { emoji: '🍛', label: 'North Indian', bg: 'from-orange-500/15 to-red-500/5' };
  if (key.includes('chinese')) return { emoji: '🍜', label: 'Chinese', bg: 'from-rose-500/15 to-amber-500/5' };
  if (key.includes('biryani')) return { emoji: '🍚', label: 'Biryani', bg: 'from-orange-600/15 to-yellow-500/5' };
  if (key.includes('dessert') || key.includes('sweet')) return { emoji: '🍨', label: 'Desserts', bg: 'from-pink-500/15 to-orange-400/5' };
  if (key.includes('street')) return { emoji: '🌮', label: 'Street Food', bg: 'from-yellow-500/15 to-orange-500/5' };
  if (key.includes('pizza') || key.includes('italian')) return { emoji: '🍕', label: 'Italian', bg: 'from-red-500/15 to-amber-500/5' };
  return { emoji: '🍽️', label: cuisine || 'Local', bg: 'from-orange-500/15 to-amber-500/5' };
}
