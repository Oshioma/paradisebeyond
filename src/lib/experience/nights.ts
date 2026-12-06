import type { Departure } from "@/lib/types";

/** Whole nights between two YYYY-MM-DD dates (UTC, so DST never shifts it). */
export function nightsBetween(start: string, end: string): number | undefined {
  const a = Date.parse(`${start.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${end.slice(0, 10)}T00:00:00Z`);
  if (!isFinite(a) || !isFinite(b) || b <= a) return undefined;
  return Math.round((b - a) / 86_400_000);
}

/**
 * How many nights a retreat lasts, from its real departure dates — e.g.
 * "6 nights", or "6–7 nights" if departures differ. Falls back to the retreat's
 * length in days when no departure has usable dates.
 */
export function stayLengthLabel(departures: Pick<Departure, "startDate" | "endDate">[] | undefined, durationDays: number): string {
  const nights = (departures ?? [])
    .map((d) => nightsBetween(d.startDate, d.endDate))
    .filter((n): n is number => typeof n === "number");
  if (!nights.length) return `${durationDays} days`;
  const min = Math.min(...nights);
  const max = Math.max(...nights);
  const unit = max === 1 ? "night" : "nights";
  return min === max ? `${min} ${unit}` : `${min}–${max} ${unit}`;
}
