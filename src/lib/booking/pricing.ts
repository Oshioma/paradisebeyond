import type { Departure, Experience, RoomType } from "@/lib/types";
import { splitCommission } from "@/lib/money";

/**
 * The platform commission rate, in basis points (1% = 100 bps). This is the
 * *current* configurable default. On a real booking the rate in force is
 * snapshotted onto the booking row, so later changes never rewrite history.
 * In production this comes from the `commission_rules` table.
 */
export const DEFAULT_COMMISSION_BPS = 1500; // 15%

export type PriceUnit = "person" | "room";

/** How a listing is priced. Anything but an explicit "room" is per person. */
export function priceUnitOf(e: Pick<Experience, "priceUnit">): PriceUnit {
  return e.priceUnit === "room" ? "room" : "person";
}

/** Wording for a price: "per person" / "per room", or short "pp" / "per room". */
export function priceUnitLabel(unit: PriceUnit, short = false): string {
  if (unit === "room") return "per room";
  return short ? "pp" : "per person";
}

/** Most guests one booking can put in a room when pricing is per room. */
export function maxGuestsPerRoom(room: Pick<RoomType, "occupancy">): number {
  return room.occupancy === "single" ? 1 : 2;
}

export interface PriceBreakdown {
  currency: string;
  guests: number;
  /** Per person or per room — decides what the unit price is multiplied by. */
  priceUnit: PriceUnit;
  /** How many units are charged: guests when per person, 1 room when per room. */
  units: number;
  /** Price of one unit (a person, or a room): base price + room supplement. */
  perGuestMinor: number;
  roomDeltaPerGuestMinor: number;
  subtotalMinor: number;
  depositDueNowMinor: number;
  balanceMinor: number;
  balanceDueDays: number;
  // Marketplace split (stored per booking with the snapshot rate)
  commissionRateBps: number;
  platformFeeMinor: number;
  hostNetMinor: number;
}

export function priceBooking(
  experience: Experience,
  departure: Departure,
  room: RoomType,
  guests: number,
  commissionBps: number = DEFAULT_COMMISSION_BPS,
): PriceBreakdown {
  const priceUnit = priceUnitOf(experience);
  // Per room: one booking is one room — one price and one deposit, however
  // many guests share it. Per person: everything scales with guests.
  const units = priceUnit === "room" ? 1 : guests;
  const perGuestMinor = departure.priceFromMinor + room.priceDeltaMinor;
  const subtotalMinor = perGuestMinor * units;
  const depositDueNowMinor = departure.depositMinor * units;
  const balanceMinor = subtotalMinor - depositDueNowMinor;
  const split = splitCommission(subtotalMinor, commissionBps);

  return {
    currency: experience.currency,
    guests,
    priceUnit,
    units,
    perGuestMinor,
    roomDeltaPerGuestMinor: room.priceDeltaMinor,
    subtotalMinor,
    depositDueNowMinor,
    balanceMinor,
    balanceDueDays: departure.balanceDueDays,
    commissionRateBps: commissionBps,
    platformFeeMinor: split.platformFeeMinor,
    hostNetMinor: split.hostNetMinor,
  };
}

/**
 * The share of the snapshotted platform fee attributable to a partial payment
 * (e.g. the deposit leg), proportional to how much of the subtotal it covers.
 * Using this for the deposit leg and taking the REMAINDER for the balance leg
 * guarantees the two legs' fees sum to exactly `platformFeeMinor` — no stray
 * cent is lost to, or taken from, the host.
 */
export function feeForPayment(platformFeeMinor: number, subtotalMinor: number, payNowMinor: number): number {
  if (subtotalMinor <= 0) return 0;
  return Math.round((platformFeeMinor * payNowMinor) / subtotalMinor);
}

/** Find the experience that owns a given departure id. */
export function findByDeparture(experiences: Experience[], departureId: string) {
  for (const e of experiences) {
    const d = e.departures.find((x) => x.id === departureId);
    if (d) return { experience: e, departure: d };
  }
  return null;
}
