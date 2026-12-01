import type { Night, Outcome } from "@/db/enums";

/**
 * The numbers on Stats, worked out from the plays alone. An event here is a day something was
 * played on one kind of night, so two kinds of night on one day are two events.
 */

export type StatPlay = {
  date: string;
  night: Night;
  /** The game's id, or its name as logged when it isn't matched to one */
  game: string;
  weight: number | null;
  heavy: boolean;
  /** Player ids */
  players: number[];
  /** How it ended and who won it (wins.ts), when the group tracks that */
  outcome: Outcome | null;
  winners: number[];
};

export type StatEvent = { night: Night; date: string; plays: number; games: number; people: number };

const DAY = 86_400_000;
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
/** Weeks from Monday to Sunday: 1 January 1970 was a Thursday, three days after one began */
const weekNumber = (date: string) => Math.floor((dayNumber(date) + 3) / 7);
const eventKey = (e: { night: Night; date: string }) => `${e.night}:${e.date}`;

/** The events the plays were at, oldest first */
export function eventsOf(plays: StatPlay[]): StatEvent[] {
  const by = new Map<string, { night: Night; date: string; plays: number; games: Set<string>; people: Set<number> }>();
  for (const p of plays) {
    const key = eventKey(p);
    const e = by.get(key) ?? { night: p.night, date: p.date, plays: 0, games: new Set(), people: new Set() };
    e.plays++;
    e.games.add(p.game);
    for (const id of p.players) e.people.add(id);
    by.set(key, e);
  }
  return [...by.values()]
    .map((e) => ({ night: e.night, date: e.date, plays: e.plays, games: e.games.size, people: e.people.size }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.night.localeCompare(b.night));
}

/** The most weeks in a row with at least one event (Monday to Sunday), the latest such run on a tie */
export function weekStreak(dates: string[]): { weeks: number; from: string; to: string } | null {
  const sorted = [...new Set(dates)].sort();
  if (!sorted.length) return null;
  let best = { weeks: 1, from: sorted[0], to: sorted[0] };
  let run = { weeks: 1, from: sorted[0], to: sorted[0] };
  for (let i = 1; i < sorted.length; i++) {
    const gap = weekNumber(sorted[i]) - weekNumber(sorted[i - 1]);
    if (gap === 0) run.to = sorted[i];
    else run = gap === 1 ? { weeks: run.weeks + 1, from: run.from, to: sorted[i] } : { weeks: 1, from: sorted[i], to: sorted[i] };
    if (run.weeks >= best.weeks) best = { ...run };
  }
  return best;
}

/** The longest wait between one event and the next, in days */
export function longestGap(dates: string[]): { days: number; from: string; to: string } | null {
  const sorted = [...new Set(dates)].sort();
  let best: { days: number; from: string; to: string } | null = null;
  for (let i = 1; i < sorted.length; i++) {
    const days = dayNumber(sorted[i]) - dayNumber(sorted[i - 1]);
    if (!best || days >= best.days) best = { days, from: sorted[i - 1], to: sorted[i] };
  }
  return best;
}

export type PersonStats = {
  id: number;
  events: number;
  byNight: Record<Night, number>;
  plays: number;
  games: number;
  /** The game they've played most, and how often; the latest played on a tie */
  top: { game: string; plays: number } | null;
  /** The most events in a row they came to, counting one kind of night at a time */
  run: number;
};

/** Each person who played: how often they came and what they played, most events first */
export function peopleStats(plays: StatPlay[]): PersonStats[] {
  const events = eventsOf(plays);
  const people = new Map<number, { events: Set<string>; plays: number; games: Map<string, number> }>();
  for (const p of plays)
    for (const id of p.players) {
      const s = people.get(id) ?? { events: new Set(), plays: 0, games: new Map() };
      s.events.add(eventKey(p));
      s.plays++;
      // Plays are oldest first, so deleting and setting again keeps the latest played last
      const n = (s.games.get(p.game) ?? 0) + 1;
      s.games.delete(p.game);
      s.games.set(p.game, n);
      people.set(id, s);
    }
  return [...people]
    .map(([id, s]): PersonStats => {
      let run = 0;
      for (const night of ["core", "casual"] as const) {
        let current = 0;
        for (const e of events)
          if (e.night === night) {
            current = s.events.has(eventKey(e)) ? current + 1 : 0;
            run = Math.max(run, current);
          }
      }
      let top: PersonStats["top"] = null;
      for (const [game, n] of s.games) if (!top || n >= top.plays) top = { game, plays: n };
      const byNight = { core: 0, casual: 0 };
      for (const key of s.events) byNight[key.split(":")[0] as Night]++;
      return { id, events: s.events.size, byNight, plays: s.plays, games: s.games.size, top, run };
    })
    .sort((a, b) => b.events - a.events || b.plays - a.plays);
}

/** When each game was first played, oldest first */
export function firstPlays(plays: StatPlay[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const p of [...plays].sort((a, b) => a.date.localeCompare(b.date))) if (!first.has(p.game)) first.set(p.game, p.date);
  return first;
}

export type GameCount = { game: string; plays: number; byNight: Record<Night, number>; events: number; people: number; last: string };

/** Games by how often they were played, then by how recently */
export function mostPlayed(plays: StatPlay[]): GameCount[] {
  const by = new Map<string, { plays: number; byNight: Record<Night, number>; events: Set<string>; people: Set<number>; last: string }>();
  for (const p of plays) {
    const g = by.get(p.game) ?? { plays: 0, byNight: { core: 0, casual: 0 }, events: new Set(), people: new Set(), last: p.date };
    g.plays++;
    g.byNight[p.night]++;
    g.events.add(eventKey(p));
    for (const id of p.players) g.people.add(id);
    if (p.date > g.last) g.last = p.date;
    by.set(p.game, g);
  }
  return [...by]
    .map(([game, g]) => ({ game, plays: g.plays, byNight: g.byNight, events: g.events.size, people: g.people.size, last: g.last }))
    .sort((a, b) => b.plays - a.plays || b.last.localeCompare(a.last));
}

type Count = Record<Night, number> & { total: number };
const count = (): Count => ({ core: 0, casual: 0, total: 0 });

/** Plays, events and games in a year, for the table of years */
export type YearRow = { year: string; plays: number; events: number; games: number; newGames: number };

/**
 * Everything Stats shows for a year ("2025") or, with `year` null, for all time. `all` is every
 * play someone can see, so a game counts as new to the group only the first time it was played.
 */
export function buildStats(all: StatPlay[], year: string | null) {
  const plays = year ? all.filter((p) => p.date.startsWith(year)) : all;
  const events = eventsOf(plays);
  const firsts = firstPlays(all);
  const games = mostPlayed(plays);

  const totals = { plays: count(), events: count() };
  for (const p of plays) {
    totals.plays[p.night]++;
    totals.plays.total++;
  }
  for (const e of events) {
    totals.events[e.night]++;
    totals.events.total++;
  }
  const newGames = [...firsts].filter(([, date]) => (year ? date.startsWith(year) : true));

  // Records
  const dates = events.map((e) => e.date);
  const biggest = events.reduce<StatEvent | null>((b, e) => (!b || e.plays > b.plays || (e.plays === b.plays && e.people >= b.people) ? e : b), null);
  const crowded = events.reduce<StatEvent | null>((b, e) => (!b || e.people >= b.people ? e : b), null);
  const months = new Map<string, { plays: number; events: number }>();
  for (const p of plays) {
    const m = months.get(p.date.slice(0, 7)) ?? { plays: 0, events: 0 };
    m.plays++;
    months.set(p.date.slice(0, 7), m);
  }
  for (const e of events) months.get(e.date.slice(0, 7))!.events++;
  const busiest = [...months].reduce<{ month: string; plays: number; events: number } | null>((b, [month, m]) => (!b || m.plays >= b.plays ? { month, ...m } : b), null);
  const weekdays = Array.from({ length: 7 }, () => 0);
  for (const d of new Set(dates)) weekdays[new Date(`${d}T00:00:00Z`).getUTCDay()]++;
  // A usual day is one that's ahead of the rest, not tied with another
  const most = Math.max(...weekdays);
  const usualDay = most > 0 && weekdays.filter((n) => n === most).length === 1 ? weekdays.indexOf(most) : null;
  const days = new Set(dates).size;
  const heaviest = plays.reduce<StatPlay | null>((h, p) => (p.weight !== null && (!h || p.weight > h.weight!) ? p : h), null);

  return {
    year,
    totals,
    games: games.length,
    /** Everyone who played, guests too */
    players: new Set(plays.flatMap((p) => p.players)).size,
    /** Games played for the first time in the year (all of them, for all time), newest first */
    newGames: newGames.map(([game, date]) => ({ game, date })).reverse(),
    mostPlayed: games,
    people: peopleStats(plays),
    records: {
      streak: weekStreak(dates),
      gap: longestGap(dates),
      biggest,
      crowded,
      busiest,
      usualDay: usualDay === null ? null : { day: usualDay, share: weekdays[usualDay] / days },
      heavyShare: plays.length ? plays.filter((p) => p.heavy).length / plays.length : null,
      heaviest,
      perEvent: events.length ? { plays: plays.length / events.length, people: events.reduce((n, e) => n + e.people, 0) / events.length } : null,
    },
    first: plays[0]?.date ?? null,
  };
}

/** Each year with plays, newest first */
export function yearRows(all: StatPlay[]): YearRow[] {
  const firsts = firstPlays(all);
  const years = [...new Set(all.map((p) => p.date.slice(0, 4)))].sort().reverse();
  return years.map((year) => {
    const plays = all.filter((p) => p.date.startsWith(year));
    return {
      year,
      plays: plays.length,
      events: eventsOf(plays).length,
      games: new Set(plays.map((p) => p.game)).size,
      newGames: [...firsts.values()].filter((d) => d.startsWith(year)).length,
    };
  });
}
