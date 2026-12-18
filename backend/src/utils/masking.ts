/**
 * Masks sensitive Indian identity or business numbers so raw identifiers
 * are never exposed in API responses, database logs, or audit records.
 */

export function maskPanNumber(rawPan: string): string {
  const cleaned = rawPan.trim().toUpperCase();
  if (cleaned.length !== 10) {
    return "XXXXXXXXXX";
  }
  return `XXXXX${cleaned.slice(5, 9)}${cleaned.slice(9)}`;
}

export function maskLast4(last4?: string | null): string | null {
  if (!last4) return null;
  const digits = last4.replace(/\D/g, "").slice(-4);
  if (digits.length !== 4) return null;
  return `XXXX-XXXX-${digits}`;
}

export function extractLast4Digits(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return null;
  return digits.slice(-4);
}
