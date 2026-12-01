import { describe, expect, it } from "vitest";
import { dodge } from "./taste-strip";

describe("dodge", () => {
  it("leaves faces that are already apart where they are", () => {
    expect(dodge([10, 50, 90], 8)).toEqual([10, 50, 90]);
  });

  it("spreads a bunch evenly around where it sits, never closer than the gap", () => {
    const out = dodge([49, 50, 51], 8);
    expect(out).toEqual([42, 50, 58]);
  });

  it("keeps faces on the line at its ends", () => {
    const out = dodge([99, 100, 100], 8);
    expect(out.at(-1)).toBe(100);
    expect(out[1] - out[0]).toBeGreaterThanOrEqual(8);
    expect(dodge([0, 0], 8)[0]).toBe(0);
  });
});
