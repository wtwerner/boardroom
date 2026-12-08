import { describe, expect, it } from "vitest";
import { formatPlayMessage, parseDate, parsePlayMessage, readResults, resultsText } from "./play-parser";

const ts = "2026-10-17T02:30:00.000Z"; // Fri Oct 16, 10:30pm in New York
const tz = "America/New_York";

describe("parsePlayMessage", () => {
  it("parses the group's emoji template", () => {
    const plays = parsePlayMessage({
      timestamp: "2026-10-19T03:10:00.000Z",
      timeZone: tz,
      mentions: [
        { id: "100000000000000001", username: "sam", global_name: "Sam" },
        { id: "100000000000000002", username: "alexb", global_name: "Alex" },
        { id: "100000000000000003", username: "jordan", global_name: null },
        { id: "100000000000000004", username: "casey", global_name: "Casey" },
      ],
      content: [
        "📅 **10/18/26**",
        "📍 Alex’s",
        "🤼 <@100000000000000001> <@100000000000000002> <@100000000000000003> <@100000000000000004> ",
        "🎲: [Dune Imperium Uprising](https://boardgamegeek.com/boardgame/397598/dune-imperium-uprising)",
      ].join("\n"),
    });
    expect(plays).toEqual([
      {
        gameName: "Dune Imperium Uprising",
        bggId: 397598,
        playedOn: "2026-10-18",
        location: "Alex’s",
        notes: undefined,
        players: [
          { name: "Sam", discordId: "100000000000000001" },
          { name: "Alex", discordId: "100000000000000002" },
          { name: "jordan", discordId: "100000000000000003" },
          { name: "Casey", discordId: "100000000000000004" },
        ],
      },
    ]);
  });


  it("parses a simple key/value template", () => {
    const plays = parsePlayMessage({
      timestamp: ts,
      timeZone: tz,
      content: [
        "**Game:** Cascadia",
        "**Players:** Sam, Alex & Jordan",
        "**Winner:** Alex",
        "**Location:** Sam's place",
      ].join("\n"),
    });
    expect(plays).toEqual([
      {
        gameName: "Cascadia",
        playedOn: "2026-10-16",
        location: "Sam's place",
        notes: undefined,
        players: [
          { name: "Sam", discordId: undefined },
          { name: "Alex", discordId: undefined, won: true },
          { name: "Jordan", discordId: undefined },
        ],
        outcome: "won",
      },
    ]);
  });

  it("resolves Discord mentions, reads the winner and ignores scores", () => {
    const [play] = parsePlayMessage({
      timestamp: ts,
      timeZone: tz,
      mentions: [{ id: "111", username: "samthegreat", global_name: "Sam" }],
      content: "Game: Wingspan\nScores: <@111> 87, Alex (92)\nWinner: Alex",
    })!;
    expect(play.players).toEqual([
      { name: "Sam", discordId: "111" },
      { name: "Alex", discordId: undefined, won: true },
    ]);
    expect(play.outcome).toBe("won");
  });

  it("splits a multi-game night into one play per game", () => {
    const plays = parsePlayMessage({
      timestamp: ts,
      content: "Date: 10/3\nGames: Raiders and Traders, Azul; The Crew\nPlayers: Sam and Alex\nWinner: Sam",
    })!;
    expect(plays.map((p) => p.gameName)).toEqual(["Raiders and Traders", "Azul", "The Crew"]);
    expect(plays.every((p) => p.playedOn === "2026-10-03")).toBe(true);
    expect(plays[0].players).toEqual([
      { name: "Sam", discordId: undefined },
      { name: "Alex", discordId: undefined },
    ]);
  });

  it("splits linked games joined with + in the emoji template", () => {
    const plays = parsePlayMessage({
      timestamp: "2026-06-01T04:36:00.000Z",
      timeZone: tz,
      mentions: [
        { id: "100000000000000001", username: "sam", global_name: "Sam" },
        { id: "100000000000000002", username: "alexb", global_name: "Alex" },
      ],
      content: [
        "📅 **5/31/26**",
        "📍 Sam’s",
        "🤼 <@100000000000000001> <@100000000000000002>",
        "🎲: [Endeavor: Deep Sea](https://boardgamegeek.com/boardgame/367150/endeavor-deep-sea) + [The White Castle](https://boardgamegeek.com/boardgame/371942/the-white-castle)",
      ].join("\n"),
    })!;
    expect(plays.map((p) => [p.gameName, p.bggId])).toEqual([
      ["Endeavor: Deep Sea", 367150],
      ["The White Castle", 371942],
    ]);
    expect(plays.every((p) => p.playedOn === "2026-05-31" && p.location === "Sam’s" && p.players.length === 2)).toBe(true);
  });

  it("treats every BGG link on a game line as its own game, whatever joins them", () => {
    const games = (line: string) => parsePlayMessage({ timestamp: ts, content: `🎲 ${line}` })!.map((p) => p.gameName);
    expect(games("[Azul](https://boardgamegeek.com/boardgame/230802) & [Skull](https://boardgamegeek.com/boardgame/92415)")).toEqual(["Azul", "Skull"]);
    expect(games("[Azul](https://boardgamegeek.com/boardgame/230802) [Skull](https://boardgamegeek.com/boardgame/92415)")).toEqual(["Azul", "Skull"]);
    expect(games("Cascadia + Heat")).toEqual(["Cascadia", "Heat"]);
    // Titles that contain "&" stay whole when they aren't separate links
    expect(games("Lewis & Clark")).toEqual(["Lewis & Clark"]);
  });

  it("reads a 🎲: line with the games listed under it, the casual night's way", () => {
    const plays = parsePlayMessage({
      timestamp: "2026-07-20T15:00:00.000Z",
      timeZone: tz,
      mentions: [
        { id: "100000000000000001", username: "sam", global_name: "Sam" },
        { id: "100000000000000002", username: "alexb", global_name: "Alex" },
      ],
      content: [
        "📅 **7/19/26**",
        "📍 Belmont Tavern",
        "🤼 <@100000000000000001> <@100000000000000002> +Chad + his fam",
        "🧵 https://discord.com/channels/1/2",
        "🎲:",
        "- [Love Letter](https://boardgamegeek.com/boardgame/129622/love-letter)",
        "- Century: Spice Road",
        "- ??",
      ].join("\n"),
    })!;
    expect(plays.map((p) => [p.gameName, p.bggId])).toEqual([
      ["Love Letter", 129622],
      ["Century: Spice Road", undefined],
    ]);
    expect(plays[0].playedOn).toBe("2026-07-19");
    expect(plays[0].players).toEqual([
      { name: "Sam", discordId: "100000000000000001" },
      { name: "Alex", discordId: "100000000000000002" },
      { name: "Chad", discordId: undefined },
    ]);
  });

  it("returns null for chatter", () => {
    expect(parsePlayMessage({ timestamp: ts, content: "anyone up for games friday?" })).toBeNull();
  });
});

describe("parseDate", () => {
  it.each([
    ["2026-09-30", "2026-09-30"],
    ["10/12/2025", "2025-10-12"],
    ["10/12/25", "2025-10-12"],
    ["Oct 12", "2026-10-12"],
    ["October 1st, 2024", "2024-10-01"],
    ["12 Sept", "2026-09-12"],
    ["Dec 28", "2025-12-28"], // later in the year than the post → last year
    ["yesterday", "2026-10-15"],
    ["last Tuesday", "2026-10-13"],
    ["Friday", "2026-10-16"],
  ])("%s → %s", (raw, expected) => {
    expect(parseDate(raw, ts, tz)).toBe(expected);
  });
});

describe("formatPlayMessage", () => {
  it("round-trips through the parser", () => {
    const play = {
      games: [{ gameName: "Heat: Pedal to the Metal", bggId: 366013 }],
      playedOn: "2026-10-16",
      location: "Sam's",
      notes: "Rainy track",
      players: [{ name: "Sam", discordId: "111" }, { name: "Riley" }],
    };
    const content = formatPlayMessage(play);
    expect(content).toBe(
      ["📅 **10/16/26**", "📍 Sam's", "🤼 <@111>, Riley", "🎲: [Heat: Pedal to the Metal](https://boardgamegeek.com/boardgame/366013)", "📝 Rainy track"].join("\n"),
    );
    const [parsed] = parsePlayMessage({
      content,
      timestamp: ts,
      timeZone: tz,
      mentions: [{ id: "111", username: "sam", global_name: "Sam" }],
    })!;
    expect(parsed).toEqual({
      gameName: "Heat: Pedal to the Metal",
      bggId: 366013,
      playedOn: "2026-10-16",
      location: "Sam's",
      notes: "Rainy track",
      players: [
        { name: "Sam", discordId: "111" },
        { name: "Riley", discordId: undefined },
      ],
    });
  });
});

describe("formatPlayMessage with several games", () => {
  it("joins them on one 🎲 line that parses back into one play each, in order", () => {
    const content = formatPlayMessage({
      games: [
        { gameName: "Endeavor: Deep Sea", bggId: 367150 },
        { gameName: "The White Castle", bggId: 371942 },
        { gameName: "Skull" },
      ],
      playedOn: "2026-05-31",
      players: [{ name: "Sam" }],
    });
    expect(content).toContain(
      "🎲: [Endeavor: Deep Sea](https://boardgamegeek.com/boardgame/367150) + [The White Castle](https://boardgamegeek.com/boardgame/371942) + Skull",
    );
    const plays = parsePlayMessage({ content, timestamp: "2026-06-01T03:00:00Z", timeZone: tz })!;
    expect(plays.map((p) => [p.gameName, p.bggId])).toEqual([
      ["Endeavor: Deep Sea", 367150],
      ["The White Castle", 371942],
      ["Skull", undefined],
    ]);
  });
});

describe("who won", () => {
  const mentions = [
    { id: "100000000000000001", username: "sam", global_name: "Sam" },
    { id: "100000000000000002", username: "alexb", global_name: "Alex" },
  ];
  const parse = (lines: string[]) => parsePlayMessage({ content: lines.join("\n"), timestamp: ts, timeZone: tz, mentions })!;

  it("marks the players a 🏆 line names, by mention or by name", () => {
    const [play] = parse(["🤼 <@100000000000000001>, <@100000000000000002>, Jordan", "🎲: Azul", "🏆 Alex, Jordan"]);
    expect(play.outcome).toBe("won");
    expect(play.players.filter((p) => p.won).map((p) => p.name)).toEqual(["Alex", "Jordan"]);
    expect(play.players).toHaveLength(3);
  });

  it("adds nobody from a winner's line, and says nothing when it names nobody who played", () => {
    const [play] = parse(["🤼 Sam", "🎲: Azul", "🏆 Casey"]);
    expect(play.players).toEqual([{ name: "Sam", discordId: "100000000000000001" }]);
    expect(play.outcome).toBeUndefined();
    const [free] = parse(["🤼 Sam, Alex", "🎲: Azul", "Winner: Alex by 3 points 🎉"]);
    expect(free.players.map((p) => p.name)).toEqual(["Sam", "Alex"]);
    expect(free.outcome).toBeUndefined();
  });

  it("finds a winner written another way than on the players line", () => {
    const [byName] = parse(["🤼 <@100000000000000001>, Jordan", "🎲: Azul", "Winner: Sam won by 5"]);
    expect(byName.players.filter((p) => p.won).map((p) => p.name)).toEqual(["Sam"]);
    const [byMention] = parse(["🤼 Sam, Jordan", "🎲: Azul", "🏆 <@100000000000000002>"]);
    expect(byMention.outcome).toBeUndefined();
    const [both] = parse(["🤼 Alex, Jordan", "🎲: Azul", "🏆 <@100000000000000002>"]);
    expect(both.players.filter((p) => p.won).map((p) => p.name)).toEqual(["Alex"]);
  });

  it("reads everyone winning together, and nobody winning, in so many words", () => {
    for (const line of ["🏆 Everyone won", "🏆 We won", "Winner: all of us"]) {
      const [play] = parse(["🤼 Sam, Alex", "🎲: The Crew", line]);
      expect([play.outcome, play.players.every((p) => p.won)]).toEqual(["won", true]);
    }
    for (const line of ["Winner: nobody won", "🏆 No one won"]) expect(parse(["🤼 Sam, Alex", "🎲: Azul", line])[0].outcome).toBe("none");
  });

  it("keeps a winner to their own game when a post lists several", () => {
    const plays = parse(["🤼 Sam, Alex", "🎲: Catan + Skull", "🏆 Catan: Casey · Skull: Alex"]);
    expect(plays.map((p) => p.players.map((x) => x.name))).toEqual([
      ["Sam", "Alex"],
      ["Sam", "Alex"],
    ]);
    expect(plays.map((p) => p.outcome)).toEqual([undefined, "won"]);
  });

  it("reads a co-op loss and a game nobody won", () => {
    expect(parse(["🤼 Sam, Alex", "🎲: The Crew", "🏆 Everyone lost"])[0]).toMatchObject({ outcome: "lost" });
    expect(parse(["🤼 Sam, Alex", "🎲: The Crew", "Winner: we lost"])[0]).toMatchObject({ outcome: "lost" });
    expect(parse(["🤼 Sam, Alex", "🎲: Azul", "🏆 No winner"])[0]).toMatchObject({ outcome: "none" });
    expect(parse(["🤼 Sam, Alex", "🎲: Azul", "Who won: nobody"])[0]).toMatchObject({ outcome: "none" });
  });

  it("gives each of several games its own result, and none to a game it doesn't name", () => {
    const plays = parse(["🤼 Sam, Alex", "🎲: Catan + Catan: Seafarers + Skull", "🏆 Catan: Seafarers: Sam · Catan: Alex"]);
    expect(plays.map((p) => [p.gameName, p.outcome, p.players.filter((x) => x.won).map((x) => x.name)])).toEqual([
      ["Catan", "won", ["Alex"]],
      ["Catan: Seafarers", "won", ["Sam"]],
      ["Skull", undefined, []],
    ]);
  });

  it("round-trips through formatPlayMessage", () => {
    const content = formatPlayMessage({
      games: [
        { gameName: "Azul", bggId: 230802, result: { outcome: "won", winners: [{ name: "Sam", discordId: "100000000000000001" }, { name: "Riley" }] } },
        { gameName: "The Crew", result: { outcome: "lost", winners: [] } },
        { gameName: "Skull" },
      ],
      playedOn: "2026-10-16",
      players: [{ name: "Sam", discordId: "100000000000000001" }, { name: "Alex", discordId: "100000000000000002" }, { name: "Riley" }],
    });
    expect(content).toContain("🏆 Azul: <@100000000000000001>, Riley · The Crew: Everyone lost");
    const plays = parsePlayMessage({ content, timestamp: ts, timeZone: tz, mentions })!;
    expect(plays.map((p) => [p.outcome, p.players.filter((x) => x.won).map((x) => x.name)])).toEqual([
      ["won", ["Sam", "Riley"]],
      ["lost", []],
      [undefined, []],
    ]);
  });

  it("writes nothing when no game has a result", () => {
    expect(resultsText([{ gameName: "Azul" }, { gameName: "Skull", result: { outcome: "won", winners: [] } }], (p) => p.name)).toBeNull();
    expect(resultsText([{ gameName: "Azul", result: { outcome: "none", winners: [] } }], (p) => p.name)).toBe("No winner");
  });

  it("leaves a line it can't place alone", () => {
    expect(readResults("Sam", ["Azul", "Skull"])).toEqual([null, null]);
    expect(readResults("  ", ["Azul"])).toEqual([null]);
  });
});
