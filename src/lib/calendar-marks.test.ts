import { describe, expect, it } from "vitest";
import { type MarkNight, calendarMarks } from "./calendar-marks";

const night = (over: Partial<MarkNight>): MarkNight => ({
  id: 1, night: "core", title: "Game night", date: "2026-12-04", time: "19:00", fromPlays: false, cancelled: false, rule: null, slot: null, repeatIndex: 1, repeatChanges: {}, nextId: null, ...over,
});

describe("calendarMarks", () => {
  it("marks events with their time, in order through the day", () => {
    const marks = calendarMarks({ today: "2026-12-01", polls: [], nights: [night({ id: 2, time: "19:00" }), night({ id: 3, title: "Game day", time: "10:00" })] });
    expect(marks.map((m) => [m.title, m.time, m.href])).toEqual([["Game day", "10am", "/events/3"], ["Game night", "7pm", "/events/2"]]);
  });

  it("leaves off the time of an event made from logged plays", () => {
    expect(calendarMarks({ today: "2026-11-01", polls: [], nights: [night({ fromPlays: true })] })[0].time).toBeNull();
  });

  it("draws a repeating event's next dates from the latest of the series, linking to it", () => {
    const marks = calendarMarks({ today: "2026-12-01", polls: [], nights: [night({ id: 5, rule: { every: 1, unit: "week" } })] });
    const repeats = marks.filter((m) => m.kind === "repeat");
    expect(repeats.slice(0, 2).map((m) => m.date)).toEqual(["2026-12-11", "2026-12-18"]);
    expect(repeats.length).toBe(8);
    expect(repeats.every((m) => m.href === "/events/5")).toBe(true);
    // One that's already made its next one draws nothing
    expect(calendarMarks({ today: "2026-12-01", polls: [], nights: [night({ rule: { every: 1, unit: "week" }, nextId: 6 })] }).filter((m) => m.kind === "repeat")).toEqual([]);
  });

  it("leaves off a repeat on a day that kind of night already has an event", () => {
    const marks = calendarMarks({ today: "2026-12-01", polls: [], nights: [night({ id: 5, rule: { every: 1, unit: "week" } }), night({ id: 6, date: "2026-12-18", title: "Sam's night" })] });
    expect(marks.filter((m) => m.date === "2026-12-18").map((m) => m.title)).toEqual(["Sam's night"]);
  });

  it("names a repeat for its own day when the name came from the template", () => {
    const marks = calendarMarks({ today: "2026-12-01", polls: [], nights: [night({ title: "12/4/26 Game Night", template: "{date} Game Night", rule: { every: 1, unit: "week" } })] });
    expect(marks.find((m) => m.kind === "repeat")?.title).toBe("12/11/26 Game Night");
  });

  it("marks the dates on offer that haven't gone by", () => {
    const marks = calendarMarks({
      today: "2026-12-10",
      nights: [],
      polls: [{ nightId: 9, night: "casual", title: "Brass all-nighter", dates: [{ date: "2026-12-05", time: "19:00" }, { date: "2026-12-26", time: "14:00" }] }],
    });
    expect(marks).toEqual([{ date: "2026-12-26", kind: "offer", night: "casual", title: "Brass all-nighter", time: "2pm", href: "/events/9", cancelled: false }]);
  });
});
