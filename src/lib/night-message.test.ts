import { describe, expect, it } from "vitest";
import { componentText } from "./discord-message";
import { type NightCard, buildMoreMenu, buildNightMessage, buildNightThreadCopy, changeNote, movedMessage, nightPing, seatOpenedNote, threadName } from "./night-message";
import { parseActionId } from "./interactions";

const base: NightCard = {
  id: 12,
  title: "Thursday heavy",
  startsAt: "2026-10-30T00:00:00.000Z",
  location: "Sam's place",
  capacity: null,
  cancelled: false,
  kind: "core",
  kindName: null,
  going: [{ name: "Sam", discordId: "10000000000000001", guests: 1 }, { name: "Riley" }],
  maybe: [{ name: "Alex", discordId: "10000000000000002" }],
  declined: [],
  others: 0,
  plan: { kind: "vote", lockedIn: null, proposals: [] },
  planUrl: "https://boardroom.example/events/12",
  siteName: "Boardroom",
};

type Built = ReturnType<typeof buildNightMessage>;
type Button = { label?: string; style?: number; emoji?: { id?: string; name: string }; custom_id?: string; url?: string };
const rows = (m: Built) => m.components.filter((c) => c.type === 1).map((c) => (c as { components: Button[] }).components);
const buttons = (m: Built) => rows(m).flat();

describe("buildNightMessage", () => {
  it("shows when and where in each reader's own time zone", () => {
    const text = componentText(buildNightMessage(base).components);
    expect(text).toContain("## Thursday heavy");
    expect(text).toContain("📅 <t:1793318400:F> · <t:1793318400:R>\n📍 Sam's place");
  });

  it("leaves the title to a forum post's own, where Discord shows it above the card", () => {
    const text = componentText(buildNightMessage({ ...base, inForum: true }).components);
    expect(text).not.toContain("Thursday heavy");
    expect(text.startsWith("📅")).toBe(true);
    expect(componentText(buildNightMessage({ ...base, inForum: true, cancelled: true }).components)).toContain("🚫 **Canceled**");
  });

  it("lists its tables in place of the game voted on", () => {
    const tables = [
      { time: "13:00", game: "Brass: Birmingham", hostName: "Alex", seated: 2, seats: 4, needed: 0 },
      { time: "16:00", game: null, hostName: null, seated: 1, seats: null, needed: 0 },
    ];
    const text = componentText(buildNightMessage({ ...base, plan: { kind: "vote", lockedIn: null, proposals: [{ name: "Dune: Imperium", votes: 2 }] }, tables }).components);
    expect(text).toContain("🤼 **Tables** · 2\n> 1pm · Brass: Birmingham · hosted by Alex · 2 of 4\n> 4pm · Game to decide · 1 sitting");
    expect(text).not.toContain("Dune: Imperium");
    // A bring list stays, with the tables after it
    const casual = componentText(buildNightMessage({ ...base, kind: "casual", plan: { kind: "bring", games: [{ name: "Azul", bringer: { name: "Sam" } }] }, tables }).components);
    expect(casual).toContain("Azul");
    expect(casual).toContain("**Tables** · 2");
    expect(componentText(buildNightMessage(base).components)).not.toContain("Tables");
  });

  it("says how it repeats, under where", () => {
    expect(componentText(buildNightMessage({ ...base, repeats: "Every week" }).components)).toContain("📍 Sam's place\n🔁 Every week");
    expect(componentText(buildNightMessage({ ...base, repeats: "Every week", cancelled: true }).components)).not.toContain("🔁");
  });

  it("runs who's coming together after the count, with mentions, guests and others counted by hand", () => {
    const text = componentText(buildNightMessage({ ...base, others: 2, capacity: 6 }).components);
    expect(text).toContain("✅ **Going** · 5 of 6 seats\u2003<@10000000000000001> +1, Riley and 2 others");
    expect(text).toContain("❔ **Maybe** · 1\u2003<@10000000000000002>");
    expect(text).not.toContain("Can't make it");
  });

  it("says when every seat's taken, and who's waiting for one", () => {
    const text = componentText(buildNightMessage({ ...base, capacity: 3, waitlist: [{ name: "Casey" }, { name: "Jordan", discordId: "10000000000000003" }] }).components);
    expect(text).toContain("✅ **Going** · 3 of 3 seats, full");
    expect(text).toContain("⏳ **Waiting for a seat** · 2\u2003Casey, <@10000000000000003>");
    expect(componentText(buildNightThreadCopy({ ...base, capacity: 3, waitlist: [{ name: "Casey" }] }).components)).toBe("-# ✅ 3/3 going · ⏳ 1 waiting · ❔ 1 maybe");
  });

  it("runs the maybes together on one line", () => {
    const text = componentText(buildNightMessage({ ...base, maybe: [{ name: "Alex", discordId: "10000000000000002" }, { name: "Casey" }] }).components);
    expect(text).toContain("❔ **Maybe** · 2\u2003<@10000000000000002>, Casey");
  });

  it("counts others without names when nobody named is going", () => {
    const text = componentText(buildNightMessage({ ...base, going: [], others: 1 }).components);
    expect(text).toContain("✅ **Going** · 1\u20031 other");
  });

  it("leaves the place off when there isn't one", () => {
    expect(componentText(buildNightMessage({ ...base, location: null }).components)).not.toContain("📍");
  });

  it("says when nobody has answered", () => {
    const text = componentText(buildNightMessage({ ...base, going: [], maybe: [] }).components);
    expect(text).toMatch(/✅ \*\*Going\*\* · 0$/m);
  });

  it("has a button for each answer, as the symbol its list goes by, then Games, More and a link to plan it", () => {
    const [row, link] = rows(buildNightMessage(base));
    expect(row.map((x) => x.label ?? x.emoji?.name)).toEqual(["✅", "❔", "❌", "Games", "More"]);
    // All grey: a green Going would hide its green check
    expect(new Set(row.map((x) => x.style))).toEqual(new Set([2]));
    expect(row.map((x) => parseActionId(x.custom_id))).toEqual([
      { kind: "rsvp", nightId: 12, status: "going" },
      { kind: "rsvp", nightId: 12, status: "maybe" },
      { kind: "rsvp", nightId: 12, status: "declined" },
      { kind: "games", nightId: 12 },
      { kind: "more", nightId: 12 },
    ]);
    expect(link).toEqual([expect.objectContaining({ label: "Plan it in Boardroom", url: base.planUrl })]);
  });

  it("has no Games once one's locked in, or where people bring them, so it's one row", () => {
    const labels = (plan: NightCard["plan"]) => rows(buildNightMessage({ ...base, plan })).map((r) => r.map((x) => x.label ?? x.emoji?.name));
    const one = [["✅", "❔", "❌", "More", "Plan it in Boardroom"]];
    expect(labels({ kind: "vote", lockedIn: { name: "Brass" }, proposals: [] })).toEqual(one);
    expect(labels({ kind: "bring", games: [] })).toEqual(one);
  });

  it("leaves the site link off where most people can't open it", () => {
    expect(buttons(buildNightMessage({ ...base, planUrl: null })).map((x) => x.label)).not.toContain("Plan it in Boardroom");
  });

  it("names the kind of night when the group has more than one, unless the title does", () => {
    expect(componentText(buildNightMessage({ ...base, kindName: "Casual night" }).components)).toContain("📍 Sam's place · Casual night");
    expect(componentText(buildNightMessage({ ...base, location: null, kindName: "Casual night" }).components)).toContain("-# Casual night");
    expect(componentText(buildNightMessage({ ...base, title: "1/10 Casual Night", kindName: "Casual night" }).components)).not.toContain("Casual night");
  });

  it("shows the game that's locked in, with its box", () => {
    const m = buildNightMessage({ ...base, plan: { kind: "vote", lockedIn: { name: "Brass: Birmingham", bggId: 224517, imageUrl: "https://img.example/brass.jpg" }, proposals: [] } });
    expect(componentText(m.components)).toContain("🎲 **Playing**\n[Brass: Birmingham](https://boardgamegeek.com/boardgame/224517)");
    expect(JSON.stringify(m.components)).toContain("https://img.example/brass.jpg");
  });

  it("lists proposals by votes until one is locked in, without their boxes", () => {
    const m = buildNightMessage({
      ...base,
      plan: { kind: "vote", lockedIn: null, proposals: [{ name: "Ark Nova", votes: 1, imageUrl: "https://img.example/ark.jpg" }, { name: "Brass", votes: 3, imageUrl: "https://img.example/brass.jpg" }] },
    });
    expect(componentText(m.components)).toContain("🗳️ **Proposed** · 2\n**3 votes**\u2003Brass\n**1 vote**\u2003Ark Nova");
    expect(JSON.stringify(m.components)).not.toContain("img.example");
  });

  it("shows every proposal, a line for each count of votes, without links", () => {
    const proposals = [["Ark Nova", 1], ["Brass", 3], ["Cascadia", 0], ["Dune", 1], ["Everdell", 1]].map(([name, votes], i) => ({ name: String(name), bggId: 100 + i, votes: Number(votes) }));
    const text = componentText(buildNightMessage({ ...base, plan: { kind: "vote", lockedIn: null, proposals } }).components);
    expect(text).toContain("🗳️ **Proposed** · 5\n**3 votes**\u2003Brass\n**1 vote**\u2003Ark Nova, Dune, Everdell\n**No votes yet**\u2003Cascadia");
    expect(text).not.toContain("boardgamegeek.com");
  });

  it("counts the rest of a very long list", () => {
    const proposals = Array.from({ length: 30 }, (_, i) => ({ name: `Game ${i}`, votes: 1 }));
    expect(componentText(buildNightMessage({ ...base, plan: { kind: "vote", lockedIn: null, proposals } }).components)).toContain("Game 24\n-# and 5 more");
  });

  it("lists what's being brought on a casual night", () => {
    const text = componentText(
      buildNightMessage({
        ...base,
        plan: {
          kind: "bring",
          games: [
            { name: "Cascadia", bringer: { name: "Jordan", discordId: "10000000000000004" } },
            { name: "Catan", bringer: null },
            { name: "Azul", bringer: { name: "Casey" } },
            { name: "Wingspan", bggId: 266192, bringer: { name: "Jordan", discordId: "10000000000000004" } },
          ],
        },
      }).components,
    );
    expect(text).toContain("🎲 **Bringing**\n<@10000000000000004> · Cascadia, Wingspan\nCasey · Azul\nCatan");
  });

  it("leaves the boxes of what's being brought off", () => {
    const m = buildNightMessage({ ...base, kind: "casual", plan: { kind: "bring", games: [{ name: "Azul", imageUrl: "https://img.example/azul.jpg", bringer: { name: "Casey" } }] } });
    expect(JSON.stringify(m.components)).not.toContain("img.example");
  });

  it("lists games someone's been asked to bring after what's coming, without pinging them", () => {
    const text = componentText(
      buildNightMessage({
        ...base,
        plan: {
          kind: "bring",
          games: [
            { name: "Catan", bringer: null },
            { name: "Azul", bringer: null, asked: { name: "Sam", discordId: "10000000000000001" } },
            { name: "Cascadia", bringer: { name: "Jordan" } },
          ],
        },
      }).components,
    );
    expect(text).toContain("🎲 **Bringing**\nJordan · Cascadia\n-# Asked <@10000000000000001> · Azul\nCatan");
  });

  it("opens a More menu with what each person can use", () => {
    const labels = (m: { components: Record<string, unknown>[] }) =>
      m.components.filter((c) => c.type === 1).flatMap((c) => (c as { components: Button[] }).components.map((b) => b.label));
    const ids = (m: { components: Record<string, unknown>[] }) =>
      m.components.filter((c) => c.type === 1).flatMap((c) => (c as { components: Button[] }).components.map((b) => parseActionId(b.custom_id)));
    const member = buildMoreMenu({ id: 12, title: "Thursday heavy" }, { answer: true, organize: true });
    expect(labels(member)).toEqual(["Someone else…", "Add to calendar", "Edit", "Find a new date"]);
    expect(ids(member)).toEqual([
      { kind: "for", nightId: 12 },
      { kind: "calendar", nightId: 12 },
      { kind: "edit", nightId: 12 },
      { kind: "refind", nightId: 12 },
    ]);
    expect(labels(buildMoreMenu({ id: 12, title: "Thursday heavy" }, { answer: true, organize: false }))).toEqual(["Someone else…", "Add to calendar"]);
    expect(labels(buildMoreMenu({ id: 12, title: "Thursday heavy" }, { answer: false, organize: false }))).toEqual(["Add to calendar"]);
  });

  it("marks a cancelled night and takes its buttons away", () => {
    const m = buildNightMessage({ ...base, cancelled: true });
    expect(componentText(m.components)).toContain("## ~~Thursday heavy~~\n🚫 **Canceled**");
    expect(buttons(m)).toEqual([]);
  });

  it("uses the bot's own emoji once they're uploaded", () => {
    const m = buildNightMessage({ ...base, emoji: { date: "10000000000000010", going: "10000000000000011" } });
    expect(componentText(m.components)).toContain("<:date:10000000000000010> <t:1793318400:F> · <t:1793318400:R>");
    expect(componentText(m.components)).toContain("<:going:10000000000000011> **Going**");
    expect(rows(m)[0][0].emoji).toEqual({ id: "10000000000000011", name: "going" });
  });

  it("is colored by the kind of night", () => {
    const accent = (m: Built) => (m.components.find((c) => c.type === 17) as { accent_color: number }).accent_color;
    expect(accent(buildNightMessage(base))).not.toBe(accent(buildNightMessage({ ...base, kind: "casual" })));
  });

  it("keeps names from being read as markdown", () => {
    expect(componentText(buildNightMessage({ ...base, going: [{ name: "*Casey*" }] }).components)).toContain("\\*Casey\\*");
  });
});

describe("buildNightThreadCopy", () => {
  it("is a line of counts and the post's buttons, without the card or the site's link", () => {
    const copy = buildNightThreadCopy({ ...base, capacity: 6, declined: [{ name: "Casey" }] });
    expect(componentText(copy.components)).toBe("-# ✅ 3/6 going · ❔ 1 maybe · ❌ 1 can't");
    expect(copy.components.some((c) => c.type === 17)).toBe(false);
    expect(rows(copy)).toEqual(rows(buildNightMessage(base)).slice(0, 1));
  });

  it("leaves off answers nobody's given", () => {
    expect(componentText(buildNightThreadCopy({ ...base, going: [], maybe: [] }).components)).toBe("-# ✅ 0 going");
  });

  it("says a cancelled night is, with nothing to press", () => {
    const copy = buildNightThreadCopy({ ...base, cancelled: true });
    expect(componentText(copy.components)).toBe("-# 🚫 Canceled");
    expect(rows(copy)).toEqual([]);
  });
});

describe("movedMessage", () => {
  it("points to the night's new post, with nothing to press", () => {
    const url = "https://discord.com/channels/10000000000000009/10000000000000008/10000000000000008";
    const m = movedMessage(url);
    expect(componentText(m.components)).toBe(`This event moved: [answer and talk it over in its new post](${url}).`);
    expect(m.components.some((c) => c.type === 1)).toBe(false);
  });
});

describe("threadName", () => {
  it("is the title, when it starts with its date", () => {
    expect(threadName("10/29 Game Night — TBD", base.startsAt, "America/Chicago")).toBe("10/29 Game Night — TBD");
    expect(threadName("10/29/26 Game Night", base.startsAt, "America/Chicago")).toBe("10/29/26 Game Night");
  });

  it("puts the date in front of a title without it", () => {
    expect(threadName("Thursday heavy", base.startsAt, "America/Chicago")).toBe("10/29 Thursday heavy");
    expect(threadName("10/30 Game Night", base.startsAt, "America/Chicago")).toBe("10/29 10/30 Game Night");
    expect(threadName("10/29/25 Game Night", base.startsAt, "America/Chicago")).toBe("10/29 10/29/25 Game Night");
  });

  it("fits Discord's 100 characters", () => {
    expect(threadName("x".repeat(120), base.startsAt, "America/Chicago")).toHaveLength(100);
  });
});

describe("changeNote", () => {
  const before = { startsAt: base.startsAt, location: "Sam's place", title: "Thursday heavy" };

  it("says what moved", () => {
    const note = changeNote(before, { ...before, startsAt: "2026-10-31T00:00:00.000Z", location: "Alex's" }, { name: "Sam", discordId: "10000000000000001" });
    expect(note).toBe("<@10000000000000001> changed the event:\n📅 now <t:1793404800:F> (<t:1793404800:R>)\n📍 now at Alex's");
  });

  it("says nothing when nothing people would notice changed", () => {
    expect(changeNote(before, { ...before }, { name: "Sam" })).toBeNull();
  });
});

describe("nightPing", () => {
  it("pings here, everyone or a role, and nobody otherwise", () => {
    expect(nightPing("here")).toEqual({ text: "@here", allowedMentions: { parse: ["everyone"] } });
    expect(nightPing(" everyone ")).toEqual({ text: "@everyone", allowedMentions: { parse: ["everyone"] } });
    expect(nightPing("10000000000000005")).toEqual({ text: "<@&10000000000000005>", allowedMentions: { parse: [], roles: ["10000000000000005"] } });
    expect(nightPing(undefined)).toBeNull();
    expect(nightPing("")).toBeNull();
    expect(nightPing("the group")).toBeNull();
  });

  it("goes above the card, on the post that pings", () => {
    const m = buildNightMessage(base, nightPing("here"));
    expect(m.components[0]).toEqual({ type: 10, content: "@here" });
    expect(buildNightMessage(base).components[0]).toMatchObject({ type: 17 });
  });
});

describe("seatOpenedNote", () => {
  it("tells whoever got a seat, pinging the ones in Discord", () => {
    expect(seatOpenedNote([{ name: "Casey", discordId: "10000000000000004", guests: 1 }])).toEqual({
      content: "🎟️ A seat opened up: <@10000000000000004>, you're going.",
      users: ["10000000000000004"],
    });
    expect(seatOpenedNote([{ name: "Casey" }, { name: "Jordan", discordId: "10000000000000003" }]).content).toBe("🎟️ Seats opened up: Casey and <@10000000000000003>, you're going.");
  });
});
