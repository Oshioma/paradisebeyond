import { describe, it, expect } from "vitest";
import { nightsBetween, stayLengthLabel } from "./nights";

describe("stayLengthLabel", () => {
  it("uses the departure dates, not the 7/14-day setting", () => {
    expect(stayLengthLabel([{ startDate: "2027-03-01", endDate: "2027-03-07" }], 7)).toBe("6 nights");
  });
  it("shows a range when departures differ", () => {
    expect(stayLengthLabel([
      { startDate: "2027-03-01", endDate: "2027-03-07" },
      { startDate: "2027-04-01", endDate: "2027-04-08" },
    ], 7)).toBe("6–7 nights");
  });
  it("falls back to days when no departure has usable dates", () => {
    expect(stayLengthLabel([{ startDate: "", endDate: "" }], 14)).toBe("14 days");
    expect(stayLengthLabel(undefined, 7)).toBe("7 days");
  });
  it("counts across a DST change correctly", () => {
    expect(nightsBetween("2027-03-25", "2027-04-01")).toBe(7);
  });
});
