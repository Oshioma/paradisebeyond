import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * The one date-range format used across the site, emails and checkout — always
 * with the year, months in full:
 *   same month  → "1–7 November 2027"
 *   two months  → "28 February – 6 March 2027"
 *   two years   → "28 December 2027 – 3 January 2028"
 */
export function formatDateRange(startIso: string, endIso: string): string {
  const start = new Date(startIso.slice(0, 10) + "T00:00:00Z");
  const end = new Date(endIso.slice(0, 10) + "T00:00:00Z");
  const sd = start.getUTCDate();
  const ed = end.getUTCDate();
  const sm = start.getUTCMonth();
  const em = end.getUTCMonth();
  const sy = start.getUTCFullYear();
  const ey = end.getUTCFullYear();
  if (sy !== ey) return `${sd} ${MONTHS[sm]} ${sy} – ${ed} ${MONTHS[em]} ${ey}`;
  if (sm !== em) return `${sd} ${MONTHS[sm]} – ${ed} ${MONTHS[em]} ${ey}`;
  if (sd === ed) return `${sd} ${MONTHS[em]} ${ey}`;
  return `${sd}–${ed} ${MONTHS[em]} ${ey}`;
}

export function formatFullDate(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function monthKey(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function monthName(monthIndex: number): string {
  return MONTHS[monthIndex];
}
