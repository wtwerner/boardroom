import { describe, expect, it } from "vitest";
import { correlation, discoveries, fPValue, groupsDiffer, incompleteBeta, meanTest, tPValue } from "./stats";

describe("distributions", () => {
  it("matches textbook values", () => {
    expect(incompleteBeta(0.5, 2, 2)).toBeCloseTo(0.5, 8);
    // t = 2.228 is the two-sided 5% point with 10 degrees of freedom
    expect(tPValue(2.228, 10)).toBeCloseTo(0.05, 3);
    expect(tPValue(0, 5)).toBeCloseTo(1, 8);
    // F = 4.10 is the upper 5% point for (2, 10)
    expect(fPValue(4.1, 2, 10)).toBeCloseTo(0.05, 2);
  });
});

describe("meanTest", () => {
  it("finds a clear shift and not a coin's worth of noise", () => {
    expect(meanTest([1.2, 0.9, 1.5, 1.1, 0.8, 1.3]).p).toBeLessThan(0.01);
    expect(meanTest([0.3, -0.4, 0.2, -0.1]).p).toBeGreaterThan(0.5);
  });

  it("won't be sure of three games that happen to agree closely", () => {
    // With the spread floored, three games at +0.5 aren't proof
    expect(meanTest([0.5, 0.5, 0.5]).p).toBeGreaterThan(0.1);
  });
});

describe("groupsDiffer", () => {
  it("tells people who disagree from people who agree", () => {
    expect(groupsDiffer([[1, 1.2, 0.8, 1.1], [-1, -0.9, -1.2, -1.1]])).toBeLessThan(0.01);
    expect(groupsDiffer([[0.2, -0.1, 0.3], [0.1, 0, 0.2]])).toBeGreaterThan(0.5);
  });
});

describe("discoveries", () => {
  it("keeps the strong results and drops the ones a hundred tests would turn up by luck", () => {
    const ps = [0.0001, 0.002, ...Array.from({ length: 98 }, (_, i) => 0.03 + i / 100)];
    const kept = discoveries(ps, 0.1);
    expect(kept.slice(0, 2)).toEqual([true, true]);
    // 0.03 would pass on its own, but not as the third of a hundred
    expect(kept[2]).toBe(false);
  });
});

describe("correlation", () => {
  it("gives an interval that narrows with more pairs", () => {
    const xs = Array.from({ length: 40 }, (_, i) => i);
    const ys = xs.map((x) => x + ((x * 7) % 11) * 3);
    const all = correlation(xs, ys)!;
    const few = correlation(xs.slice(0, 8), ys.slice(0, 8))!;
    expect(all.r).toBeGreaterThan(0.5);
    expect(all.high - all.low).toBeLessThan(few.high - few.low);
    expect(correlation([1, 2, 3], [1, 2, 3])).toBeNull();
  });
});
