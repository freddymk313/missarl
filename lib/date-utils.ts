// ============================================================================
// Calendar Date Utilities — timezone-safe YYYY-MM-DD validation & arithmetic
// ============================================================================

export interface ParsedCalendarDate {
  year: number;
  month: number;
  day: number;
}

export function parseIsoCalendarDate(value: string): ParsedCalendarDate | null {
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

export function validateIsoCalendarDate(
  value: unknown,
  label = "Date",
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string" || !value.trim()) {
    return { ok: false, error: `${label} is required.` };
  }
  const trimmed = value.trim();
  const parsed = parseIsoCalendarDate(trimmed);
  if (!parsed) {
    return {
      ok: false,
      error: `${label} must be a valid calendar date (YYYY-MM-DD).`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateOptionalIsoCalendarDate(
  value: unknown,
  label = "Date",
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === undefined || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value === "string" && !value.trim()) {
    return { ok: true, value: null };
  }
  return validateIsoCalendarDate(value, label);
}

export function getTodayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parsed = parseIsoCalendarDate(isoDate);
  if (!parsed) return isoDate;
  const dt = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day + days),
  );
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function diffIsoCalendarDays(
  startIso: string,
  endIso: string,
): number | null {
  const a = parseIsoCalendarDate(startIso);
  const b = parseIsoCalendarDate(endIso);
  if (!a || !b) return null;
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

export function toIsoDateSlice(value: string | null | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : "";
}
