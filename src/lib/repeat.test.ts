import { describe, expect, it } from "vitest";
import { nextDate, repeatLabel } from "./repeat";

describe("nextDate", () => {
  it("goes a week or two on", () => {
    expect(nextDate("2026-12-04", "weekly")).toBe("2026-12-11");
    expect(nextDate("2026-12-25", "weekly")).toBe("2027-01-01");
    expect(nextDate("2026-12-04", "biweekly")).toBe("2026-12-18");
  });

  it("keeps the weekday and week of the month", () => {
    // The first Friday of December, then of January
    expect(nextDate("2026-12-04", "monthly")).toBe("2027-01-01");
    // The second Saturday
    expect(nextDate("2026-11-14", "monthly")).toBe("2026-12-12");
    // The fourth Thursday
    expect(nextDate("2026-11-26", "monthly")).toBe("2026-12-24");
  });

  it("keeps a fifth weekday as the month's last", () => {
    // Tuesday Dec 29 is the fifth Tuesday; January's last is the 26th
    expect(nextDate("2026-12-29", "monthly")).toBe("2027-01-26");
    // The fifth Friday of January 2027 is the 29th; February's last is the 26th
    expect(nextDate("2027-01-29", "monthly")).toBe("2027-02-26");
  });
});

describe("repeatLabel", () => {
  it("says how it repeats", () => {
    expect(repeatLabel("weekly", "2026-12-04")).toBe("Every week");
    expect(repeatLabel("biweekly", "2026-12-04")).toBe("Every 2 weeks");
    expect(repeatLabel("monthly", "2026-12-04")).toBe("Every month, on the first Friday");
    expect(repeatLabel("monthly", "2026-12-29")).toBe("Every month, on the last Tuesday");
  });
});
