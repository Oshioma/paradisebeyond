import { describe, it, expect } from "vitest";
import { formatDateRange } from "./utils";

describe("formatDateRange", () => {
  it("same month: '1–7 November 2027'", () => {
    expect(formatDateRange("2027-11-01", "2027-11-07")).toBe("1–7 November 2027");
  });
  it("across months, full month names", () => {
    expect(formatDateRange("2027-02-28", "2027-03-06")).toBe("28 February – 6 March 2027");
  });
  it("across years shows both years", () => {
    expect(formatDateRange("2027-12-28", "2028-01-03")).toBe("28 December 2027 – 3 January 2028");
  });
  it("accepts full timestamps", () => {
    expect(formatDateRange("2027-11-01T00:00:00Z", "2027-11-07T00:00:00Z")).toBe("1–7 November 2027");
  });
});
