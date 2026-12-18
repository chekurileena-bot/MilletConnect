const COMPARE_KEY = "mc_compare_listing_ids";
export const MAX_COMPARE_ITEMS = 4;

export function getCompareIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(COMPARE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_COMPARE_ITEMS) : [];
  } catch {
    return [];
  }
}

export function toggleCompareId(id: string): { ids: string[]; limitReached: boolean } {
  const current = getCompareIds();
  if (current.includes(id)) {
    const next = current.filter((item) => item !== id);
    window.localStorage.setItem(COMPARE_KEY, JSON.stringify(next));
    return { ids: next, limitReached: false };
  }
  if (current.length >= MAX_COMPARE_ITEMS) {
    return { ids: current, limitReached: true };
  }
  const next = [...current, id];
  window.localStorage.setItem(COMPARE_KEY, JSON.stringify(next));
  return { ids: next, limitReached: false };
}

export function clearCompareIds(): string[] {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(COMPARE_KEY);
  }
  return [];
}
