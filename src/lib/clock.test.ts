import { describe, expect, it } from "vitest";
import { clockLabel, hereLabel, missesStart } from "./clock";

describe("hereLabel and missesStart", () => {
  it("reads times the way people say them", () => {
    expect(clockLabel("15:00")).toBe("3pm");
    expect(clockLabel("09:30")).toBe("9:30am");
    expect(clockLabel("00:00")).toBe("12am");
    expect(clockLabel("12:05")).toBe("12:05pm");
  });

  it("says when someone's there", () => {
    expect(hereLabel("15:00", "18:00")).toBe("3pm to 6pm");
    expect(hereLabel("15:00", null)).toBe("from 3pm");
    expect(hereLabel(null, "18:00")).toBe("until 6pm");
    expect(hereLabel(null, null)).toBeNull();
  });

  it("finds a table that starts before someone gets there or after they've gone", () => {
    expect(missesStart("13:00", "15:00", null)).toBe("before");
    expect(missesStart("16:00", null, "16:00")).toBe("after");
    expect(missesStart("16:00", "15:00", "18:00")).toBeNull();
    expect(missesStart("13:00", null, null)).toBeNull();
  });
});
