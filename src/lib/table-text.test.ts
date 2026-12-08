import { describe, expect, it } from "vitest";
import { calendarTableNotes, myTableText, seatText, showTimes, tableLine } from "./table-text";

const brass = { time: "13:00", game: "Brass: Birmingham", hostName: "Alex", seated: 2, seats: 4, needed: 0 };
const open = { time: "16:00", game: null, hostName: null, seated: 1, seats: null, needed: 0 };

describe("table text", () => {
  it("says how full a table is, and what it needs to start", () => {
    expect(seatText(brass)).toBe("2 of 4");
    expect(seatText(open)).toBe("1 sitting");
    expect(seatText({ ...brass, seated: 1, needed: 1 })).toBe("1 of 4, needs 1 more");
  });

  it("puts a table on a line, with its time when tables start at different times", () => {
    expect(tableLine(brass, true)).toBe("1pm · Brass: Birmingham · hosted by Alex · 2 of 4");
    expect(tableLine(open, false)).toBe("Game to decide · 1 sitting");
    expect(showTimes([brass, open])).toBe(true);
    expect(showTimes([brass, { ...open, time: "13:00" }])).toBe(false);
  });

  it("puts someone's table in their calendar, or else every table", () => {
    expect(calendarTableNotes([brass, open], brass)).toEqual(["Your table: Brass: Birmingham at 1pm, hosted by Alex"]);
    expect(calendarTableNotes([brass, open])).toEqual(["Tables:", "- 1pm · Brass: Birmingham · hosted by Alex · 2 of 4", "- 4pm · Game to decide · 1 sitting"]);
    expect(calendarTableNotes([])).toEqual([]);
  });

  it("says someone's own table", () => {
    expect(myTableText(brass)).toBe("Brass: Birmingham at 1pm, hosted by Alex");
    expect(myTableText(open)).toBe("The table without a game yet at 4pm");
  });
});
