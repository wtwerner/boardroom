import { describe, expect, it } from "vitest";
import { spread } from "./taste-strip";

describe("spread", () => {
  it("leaves faces that are already apart where they are", () => {
    expect(spread([10, 50, 90])).toEqual([
      { at: 10, shift: 0, half: 0 },
      { at: 50, shift: 0, half: 0 },
      { at: 90, shift: 0, half: 0 },
    ]);
  });

  it("puts faces that would touch side by side around where they sit together", () => {
    const out = spread([49, 50, 51]);
    expect(out.map((f) => f.at)).toEqual([50, 50, 50]);
    expect(out.map((f) => f.shift)).toEqual([-1, 0, 1]);
    expect(out.every((f) => f.half === 1)).toBe(true);
  });

  it("joins a bunch that grows into the next face", () => {
    // Three faces bunched at 70 spread past 80, so the face there joins them
    const out = spread([69, 70, 71, 85]);
    expect(new Set(out.map((f) => f.at)).size).toBe(1);
    expect(out.map((f) => f.shift)).toEqual([-1.5, -0.5, 0.5, 1.5]);
  });

  it("keeps a whole bunch's faces in order, the lowest first", () => {
    const out = spread([0, 0, 2, 40]);
    expect(out.slice(0, 3).map((f) => f.shift)).toEqual([-1, 0, 1]);
    expect(out[3]).toEqual({ at: 40, shift: 0, half: 0 });
  });
});
