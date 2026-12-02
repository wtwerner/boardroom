import { describe, expect, it } from "vitest";
import { changeSlot, changesAfter, cleanRule, endsBefore, legacyOf, legacyRule, nextSlot, presetRules, ruleLabel, seriesOnEdit, slotsAfter } from "./repeat";

describe("nextSlot", () => {
  it("goes a week or two on", () => {
    expect(nextSlot("2026-12-04", { every: 1, unit: "week" })).toBe("2026-12-11");
    expect(nextSlot("2026-12-25", { every: 1, unit: "week" })).toBe("2027-01-01");
    expect(nextSlot("2026-12-04", { every: 2, unit: "week" })).toBe("2026-12-18");
  });

  it("goes through the days of the week chosen, then on `every` weeks", () => {
    const tueThu = { every: 1, unit: "week" as const, weekdays: [2, 4] };
    expect(nextSlot("2026-12-01", tueThu)).toBe("2026-12-03");
    expect(nextSlot("2026-12-03", tueThu)).toBe("2026-12-08");
    expect(nextSlot("2026-12-03", { ...tueThu, every: 2 })).toBe("2026-12-15");
  });

  it("counts days", () => {
    expect(nextSlot("2026-12-30", { every: 3, unit: "day" })).toBe("2027-01-02");
  });

  it("keeps the weekday and week of the month, a fifth being the last", () => {
    expect(nextSlot("2026-12-04", legacyRule("monthly"))).toBe("2027-01-01");
    expect(nextSlot("2026-11-14", legacyRule("monthly"))).toBe("2026-12-12");
    expect(nextSlot("2026-12-29", legacyRule("monthly"))).toBe("2027-01-26");
    expect(nextSlot("2027-01-29", legacyRule("monthly"))).toBe("2027-02-26");
  });

  it("keeps the day of the month, or the month's last when it's shorter", () => {
    expect(nextSlot("2026-12-15", { every: 1, unit: "month", monthBy: "day" })).toBe("2027-01-15");
    expect(nextSlot("2027-01-31", { every: 1, unit: "month", monthBy: "day" })).toBe("2027-02-28");
    expect(nextSlot("2026-10-15", { every: 3, unit: "month", monthBy: "day" })).toBe("2027-01-15");
  });

  it("goes a year on", () => {
    expect(nextSlot("2026-12-04", { every: 1, unit: "year" })).toBe("2027-12-04");
  });
});

describe("ending, skipping and moving", () => {
  const weekly = { every: 1, unit: "week" as const };

  it("ends after a date or a number of events", () => {
    expect(endsBefore({ ...weekly, until: "2026-12-18" }, "2026-12-18", 3)).toBe(false);
    expect(endsBefore({ ...weekly, until: "2026-12-18" }, "2026-12-25", 4)).toBe(true);
    expect(endsBefore({ ...weekly, count: 3 }, "2026-12-25", 4)).toBe(true);
  });

  it("lists the events ahead, with the ones skipped or moved", () => {
    const slots = slotsAfter({ ...weekly, count: 4 }, { slot: "2026-12-04", index: 1, time: "19:00" }, { skip: ["2026-12-11"], move: { "2026-12-18": { date: "2026-12-19", time: "14:00" } } }, { max: 10 });
    expect(slots).toEqual([
      { slot: "2026-12-11", index: 2, date: "2026-12-11", time: "19:00", skipped: true, moved: false },
      { slot: "2026-12-18", index: 3, date: "2026-12-19", time: "14:00", skipped: false, moved: true },
      { slot: "2026-12-25", index: 4, date: "2026-12-25", time: "19:00", skipped: false, moved: false },
    ]);
  });

  it("keeps the series' time even after one event moved", () => {
    expect(slotsAfter({ ...weekly, time: "19:00" }, { slot: "2026-12-04", index: 1, time: "13:00" }, {}, { max: 1 })[0].time).toBe("19:00");
  });
});

describe("ruleLabel", () => {
  it("says how it repeats", () => {
    expect(ruleLabel({ every: 1, unit: "week" }, "2026-12-04")).toBe("Every week on Friday");
    expect(ruleLabel({ every: 2, unit: "week", weekdays: [2, 4] }, "2026-12-01")).toBe("Every 2 weeks on Tuesday and Thursday");
    expect(ruleLabel(legacyRule("monthly"), "2026-12-04")).toBe("Every month on the first Friday");
    expect(ruleLabel(legacyRule("monthly"), "2026-12-29")).toBe("Every month on the last Tuesday");
    expect(ruleLabel({ every: 3, unit: "month", monthBy: "day" }, "2026-12-15")).toBe("Every 3 months on day 15");
    expect(ruleLabel({ every: 1, unit: "day" }, "2026-12-15")).toBe("Every day");
    expect(ruleLabel({ every: 1, unit: "year" }, "2026-12-04")).toBe("Every year on December 4");
    expect(ruleLabel({ every: 1, unit: "week", count: 6 }, "2026-12-04")).toBe("Every week on Friday, 6 times");
    expect(ruleLabel({ every: 1, unit: "week", until: "2027-03-01" }, "2026-12-04")).toBe("Every week on Friday, until Mar 1, 2027");
  });
});

describe("rules from the form and older sites", () => {
  it("cleans what the form sends", () => {
    expect(cleanRule({ every: "2", unit: "week", weekdays: [4, 2, 2, 9], count: 5 })).toEqual({ every: 2, unit: "week", weekdays: [2, 4], count: 5 });
    expect(cleanRule({ every: 0, unit: "week" })).toBeNull();
    expect(cleanRule({ every: 1, unit: "fortnight" })).toBeNull();
    expect(cleanRule({ every: 1, unit: "month", until: "2027-06-01", count: 3 })).toEqual({ every: 1, unit: "month", monthBy: "weekday", until: "2027-06-01" });
  });

  it("offers the common ones for a date", () => {
    expect(presetRules("2026-12-04").map((p) => ruleLabel(p.rule, "2026-12-04"))).toEqual(["Every week on Friday", "Every 2 weeks on Friday", "Every month on the first Friday"]);
  });

  it("writes the old kind of repeat when a rule is one", () => {
    expect(legacyOf({ every: 1, unit: "week", weekdays: [5] }, "2026-12-04")).toBe("weekly");
    expect(legacyOf({ every: 2, unit: "week" }, "2026-12-04")).toBe("biweekly");
    expect(legacyOf(legacyRule("monthly"), "2026-12-04")).toBe("monthly");
    expect(legacyOf({ every: 1, unit: "week", weekdays: [2, 4] }, "2026-12-01")).toBeNull();
    expect(legacyOf({ every: 1, unit: "week", count: 4 }, "2026-12-04")).toBeNull();
  });
});

describe("seriesOnEdit", () => {
  const weekly = { every: 1, unit: "week" as const, weekdays: [5] };
  const old = { repeatRule: weekly, slotDate: null, repeatIndex: 3, repeatChanges: { skip: ["2026-12-25"] }, date: "2026-12-04", time: "19:00" };

  it("starts a series on an event that didn't repeat", () => {
    expect(seriesOnEdit({ ...old, repeatRule: null }, { rule: weekly, date: "2026-12-04", time: "19:00", scope: "after" })).toEqual({ repeatRule: weekly, slotDate: null, repeatIndex: 1, repeatChanges: null });
  });

  it("leaves the series alone when nothing about it changed", () => {
    expect(seriesOnEdit(old, { rule: { ...weekly }, date: "2026-12-04", time: "19:00", scope: "after" })).toEqual({ repeatRule: weekly, slotDate: null, repeatIndex: 3, repeatChanges: { skip: ["2026-12-25"] } });
  });

  it("moves only this one, keeping its place and the series' time", () => {
    expect(seriesOnEdit(old, { rule: null, date: "2026-12-05", time: "14:00", scope: "one" })).toEqual({
      repeatRule: { ...weekly, time: "19:00" },
      slotDate: "2026-12-04",
      repeatIndex: 3,
      repeatChanges: { skip: ["2026-12-25"] },
    });
  });

  it("starts again from this one when it and the ones after move", () => {
    const sat = { every: 1, unit: "week" as const, weekdays: [6] };
    expect(seriesOnEdit(old, { rule: sat, date: "2026-12-05", time: "19:00", scope: "after" })).toEqual({ repeatRule: sat, slotDate: null, repeatIndex: 1, repeatChanges: null });
  });

  it("stops repeating", () => {
    expect(seriesOnEdit(old, { rule: null, date: "2026-12-04", time: "19:00", scope: "after" })).toEqual({ repeatRule: null, slotDate: null, repeatIndex: null, repeatChanges: null });
  });
});

describe("changeSlot", () => {
  it("skips, moves and puts back one event ahead", () => {
    const skipped = changeSlot(null, "2026-12-11", { skip: true });
    expect(skipped).toEqual({ skip: ["2026-12-11"] });
    const moved = changeSlot(skipped, "2026-12-11", { move: { date: "2026-12-12", time: "14:00" } });
    expect(moved).toEqual({ move: { "2026-12-11": { date: "2026-12-12", time: "14:00" } } });
    expect(changeSlot(moved, "2026-12-11", { undo: true })).toBeNull();
  });
});

describe("changesAfter", () => {
  it("keeps only the changes past an event, or none", () => {
    const changes = { skip: ["2026-12-11", "2027-01-01"], move: { "2026-12-18": { date: "2026-12-19", time: "14:00" } } };
    expect(changesAfter(changes, "2026-12-18")).toEqual({ skip: ["2027-01-01"] });
    expect(changesAfter(changes, "2027-01-01")).toBeNull();
  });
});
