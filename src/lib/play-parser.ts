/**
 * Turns a play-log message into structured plays. Understands the group's
 * emoji template (📅 date / 📍 place / 🤼 @mentions / 🎲 [Game](bgg link), or 🎲: with
 * one "- [Game](bgg link)" per line below it, 🏆 who won, or the bot's own symbols in their place) as
 * well as plain "Game: Cascadia / Players: Sam, Alex" lines. Pure and synchronous so it's easy to test; messages it
 * can't make sense of aren't imported.
 */

import type { Outcome } from "@/db/enums";

export type ParsedPlayer = {
  name: string;
  discordId?: string;
  /** Who it is, when the site already knows (picked on the log form): never matched by name */
  playerId?: number;
  /** They won (with the play's outcome "won") */
  won?: boolean;
};

export type ParsedPlay = {
  gameName: string;
  /** Set when the message links the game on BGG */
  bggId?: number;
  playedOn: string; // YYYY-MM-DD
  location?: string;
  notes?: string;
  players: ParsedPlayer[];
  /** How it ended, when the message (or the log form) says; null is "not recorded" from the form, and left out it isn't said */
  outcome?: Outcome | null;
};

export type MessageInput = {
  content: string;
  /** ISO timestamp of the message; used as the default play date */
  timestamp: string;
  mentions?: { id: string; username: string; global_name: string | null }[];
  timeZone?: string;
};

// Scores aren't tracked: a scores line only says who was there. Who won is, for a group that
// tracks it (TRACK_WINS); the sync leaves it out for one that doesn't.
type Field = "game" | "games" | "players" | "date" | "location" | "winner" | "scores" | "notes";

const KEY_SYNONYMS: Record<string, Field> = {
  game: "game",
  title: "game",
  "board game": "game",
  played: "games",
  games: "games",
  "games played": "games",
  players: "players",
  player: "players",
  who: "players",
  attendees: "players",
  attendance: "players",
  people: "players",
  crew: "players",
  with: "players",
  date: "date",
  when: "date",
  day: "date",
  location: "location",
  where: "location",
  place: "location",
  host: "location",
  hosted: "location",
  "hosted by": "location",
  at: "location",
  winner: "winner",
  winners: "winner",
  won: "winner",
  "who won": "winner",
  score: "scores",
  scores: "scores",
  "final score": "scores",
  "final scores": "scores",
  notes: "notes",
  note: "notes",
  comments: "notes",
  thoughts: "notes",
};

const EMOJI_KEYS: Record<string, Field> = {
  "📅": "date",
  "🗓": "date",
  "📆": "date",
  "📍": "location",
  "🏠": "location",
  "🤼": "players",
  "👥": "players",
  "🧑‍🤝‍🧑": "players",
  "🎲": "game",
  "♟": "game",
  "🏆": "winner",
  "🥇": "winner",
  "💯": "scores",
  "📝": "notes",
};

/** The bot's own emoji (src/lib/icons.ts) that start play-post lines, by name: their ids differ in each group's app */
const APP_EMOJI_KEYS: Record<string, Field> = {
  date: "date",
  place: "location",
  players: "players",
  playing: "game",
  won: "winner",
  notes: "notes",
};

const LINE_RE = /^\s*(?:[-*•>]\s*)?([A-Za-z][A-Za-z ]{0,20}?)\s*[:=]\s*(.+?)\s*$/;
const EMOJI_LINE_RE = /^\s*(\p{Extended_Pictographic}(?:[\u200d\ufe0f]|\p{Extended_Pictographic})*)\s*:?\s*(.+?)\s*$/u;
/** A line starting with a custom emoji, <:name:id> */
const APP_EMOJI_LINE_RE = /^\s*<a?:(\w+):\d+>\s*:?\s*(.+?)\s*$/;
const MENTION_RE = /<@!?(\d+)>/g;
/** "- Cascadia" under a "🎲:" or "Games:" line with nothing after it */
const BULLET_RE = /^\s*[-*•]\s+(.+?)\s*$/;
const MENTIONS_ONLY_RE = /^(?:[\s,&]*<@!?\d+>)+[\s,&]*$/;
const MD_LINK_RE = /\[([^\]]+)\]\(<?(https?:\/\/[^)>\s]+)>?\)/;
const BGG_ID_RE = /boardgamegeek\.com\/(?:boardgame|boardgameexpansion|thing)\/(\d+)/;

export function parsePlayMessage(msg: MessageInput): ParsedPlay[] | null {
  const mentions = msg.mentions ?? [];
  // Mentions stay as <@id> here so player lines keep their Discord ids
  const fields: Partial<Record<Field, string>> = {};

  /** A field whose line had no value, so the bullets under it belong to it */
  let listOf: Field | undefined;
  for (const line of stripMarkdown(msg.content).split("\n")) {
    if (!line.trim()) continue;
    const bullet = listOf && BULLET_RE.exec(line);
    if (bullet && listOf) {
      fields[listOf] = fields[listOf] ? `${fields[listOf]}\n${bullet[1]}` : bullet[1];
      continue;
    }
    listOf = listHeader(line);
    const appEmoji = APP_EMOJI_LINE_RE.exec(line);
    const emoji = appEmoji ? null : EMOJI_LINE_RE.exec(line);
    const m = appEmoji || emoji ? null : LINE_RE.exec(line);
    const field = appEmoji
      ? APP_EMOJI_KEYS[appEmoji[1]]
      : emoji
        ? EMOJI_KEYS[emoji[1].replace(/\ufe0f/g, "")]
        : m
          ? KEY_SYNONYMS[m[1].trim().toLowerCase()]
          : undefined;
    const value = (appEmoji ?? emoji ?? m)?.[2];
    if (field && value) {
      fields[field] = fields[field] ? `${fields[field]}\n${value}` : value;
    }
  }

  const games = [
    ...(fields.game ? splitGames(fields.game) : []),
    ...(fields.games ? splitGames(fields.games) : []),
  ]
    .map(parseGameRef)
    // "- ??" for a game nobody remembered
    .filter((g) => g.bggId || /[\p{L}\p{N}]/u.test(g.name));
  if (games.length === 0) return null;

  const players = new Map<string, ParsedPlayer>();
  /** `literal` names (from mentions) are used as-is rather than having a trailing "score" stripped. The player's key, or nothing for no name. */
  const addPlayer = (raw: string, discordId?: string, literal = false) => {
    const name = literal ? raw : stripScore(raw);
    if (!name) return null;
    const key = discordId ?? norm(name);
    if (!players.has(key)) players.set(key, { name, discordId });
    return key;
  };
  /** Everyone a line names, as their keys */
  const addPeople = (raw: string): string[] => {
    // "🤼 <@1> <@2> <@3>" — space-separated mentions, each one a person
    if (MENTIONS_ONLY_RE.test(raw)) {
      return [...raw.matchAll(MENTION_RE)].flatMap(([, id]) => {
        const u = mentions.find((x) => x.id === id);
        return addPlayer(u ? u.global_name || u.username : `Discord user ${id}`, id, true) ?? [];
      });
    }
    const keys: string[] = [];
    // "<@1> <@2> +Chad": mentions and +guests only separated by spaces are still one person each
    for (const part of splitList(raw.replace(/\s+(?=<@|\+\S)/g, ", "))) {
      // "+ his fam" says who else came, not who
      if (/^(?:his|her|their|my|our)\b/i.test(part)) continue;
      // A lone mention keeps its id even when Discord didn't send who it is
      const id = /^<@!?(\d+)>$/.exec(part)?.[1];
      if (id) {
        const u = mentions.find((x) => x.id === id);
        const key = addPlayer(u ? u.global_name || u.username : `Discord user ${id}`, id, true);
        if (key) keys.push(key);
        continue;
      }
      const text = resolveMentions(part, mentions);
      const u = mentions.find((x) => norm(x.global_name || x.username) === norm(stripScore(text)));
      const key = addPlayer(text, u?.id);
      if (key) keys.push(key);
    }
    return keys;
  };

  if (fields.players) addPeople(fields.players);
  // A scores line still says who was there
  if (fields.scores) addPeople(fields.scores);
  /**
   * The people a winner's line names, among those who played: by mention or by name, with "won by
   * 3" and the like left off. Free text that names nobody here adds nobody.
   */
  const findPeople = (raw: string): string[] => {
    const byName = (name: string) => [...players.entries()].find(([, p]) => norm(p.name) === norm(name))?.[0];
    const keys = new Set<string>();
    for (const part of splitList(raw.replace(/\s+(?=<@|\+\S)/g, ", "))) {
      const id = /^<@!?(\d+)>/.exec(part)?.[1];
      const u = id ? mentions.find((x) => x.id === id) : undefined;
      const name = stripScore(resolveMentions(part, mentions).replace(/\s+(?:won|wins|win)\b.*$/i, ""));
      const named = mentions.find((x) => norm(x.global_name || x.username) === norm(name));
      const key = (id && players.has(id) ? id : undefined) ?? (u && byName(u.global_name || u.username)) ?? (named && players.has(named.id) ? named.id : undefined) ?? byName(name);
      if (key) keys.add(key);
    }
    return [...keys];
  };
  // Who won each game, from the people who played it
  const results = fields.winner
    ? readResults(fields.winner, games.map((g) => g.name)).map((r) => r && { outcome: r.outcome, winners: new Set(r.everyone ? [...players.keys()] : r.winners.flatMap(findPeople)) })
    : [];

  const playedOn = parseDate(fields.date, msg.timestamp, msg.timeZone) ?? toLocalDate(msg.timestamp, msg.timeZone);

  return games.map(({ name, bggId }, i) => {
    const result = results[i];
    // Winners nobody could be matched to say nothing
    const outcome = result && (result.outcome !== "won" || result.winners.size ? result.outcome : undefined);
    return {
      gameName: name,
      ...(bggId ? { bggId } : {}),
      playedOn,
      location: fields.location?.trim() || undefined,
      notes: fields.notes?.trim() || undefined,
      players: [...players.entries()].map(([key, p]) => (outcome === "won" && result!.winners.has(key) ? { ...p, won: true } : { ...p })),
      ...(outcome ? { outcome } : {}),
    };
  });
}

const LOST_RE = /^(?:(?:every(?:one|body)|we all|all of us|the table)\s+lost|we lost|lost|the game won)\b/i;
const NO_WINNER_RE = /^(?:no ?one|nobody|none|no winner|n\/?a|-+)(?:\s+won)?\W*$/i;
/** A co-op game the table won */
const TOGETHER_RE = /^(?:every(?:one|body)|we(?: all)?|all of us|the table)(?:\s+won)?\W*$/i;

/** `everyone`: the whole table won together */
type ReadResult = { outcome: Outcome; winners: string[]; everyone?: true };

/**
 * What a winner's line says about each game: who won ("Sam, Alex"), "Everyone won", "Everyone lost" or "No winner".
 * With several games, each is named before its result ("Azul: Sam · Root: Everyone lost"), and a
 * game that isn't named has none. Names are left as written, for the players to be matched from.
 */
export function readResults(value: string, games: string[]): (ReadResult | null)[] {
  const one = (text: string): ReadResult | null => {
    const t = text.trim();
    if (!t) return null;
    if (LOST_RE.test(t)) return { outcome: "lost", winners: [] };
    if (NO_WINNER_RE.test(t)) return { outcome: "none", winners: [] };
    if (TOGETHER_RE.test(t)) return { outcome: "won", winners: [], everyone: true };
    return { outcome: "won", winners: [t] };
  };
  if (games.length === 1) return [one(value.replace(/\n/g, ", "))];
  const out: (ReadResult | null)[] = games.map(() => null);
  for (const part of value.split(/\n|\s·\s|;/)) {
    const p = part.trim().replace(/^[-*•]\s+/, "");
    // The longest name first, so "Catan: Seafarers" isn't read as Catan
    const i = games
      .map((name, j) => ({ name, j }))
      .sort((a, b) => b.name.length - a.name.length)
      .find(({ name }) => p.toLowerCase().startsWith(`${name.toLowerCase()}:`))?.j;
    if (i !== undefined) out[i] = one(p.slice(games[i].length + 1));
  }
  return out;
}

// ---------------------------------------------------------------------------

/** The field a line names without giving it a value ("🎲:", "Games:"), so a list follows */
function listHeader(line: string): Field | undefined {
  const emoji = /^\s*(\p{Extended_Pictographic}(?:[\u200d\ufe0f]|\p{Extended_Pictographic})*)\s*:?\s*$/u.exec(line);
  if (emoji) return EMOJI_KEYS[emoji[1].replace(/\ufe0f/g, "")];
  const key = /^\s*([A-Za-z][A-Za-z ]{0,20}?)\s*:\s*$/.exec(line);
  return key ? KEY_SYNONYMS[key[1].trim().toLowerCase()] : undefined;
}

function stripMarkdown(s: string) {
  return s
    .replace(/```[\s\S]*?```/g, (block) => block.slice(3, -3))
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$)/g, "$1$2")
    .replace(/^#+\s*/gm, "")
    // Markdown escapes the app adds around names ("\*Sam\*")
    .replace(/\\([\\*_~`|[\]])/g, "$1");
}

/** "[Dune Imperium Uprising](https://boardgamegeek.com/boardgame/397598/…)" → name + BGG id */
function parseGameRef(raw: string): { name: string; bggId?: number } {
  const link = MD_LINK_RE.exec(raw);
  const url = link?.[2] ?? raw;
  const id = BGG_ID_RE.exec(url)?.[1];
  const name = (link?.[1] ?? raw.replace(/<?https?:\/\/\S+>?/, "")).trim();
  return { name: name || `BGG #${id}`, ...(id ? { bggId: Number(id) } : {}) };
}

function resolveMentions(s: string, mentions: NonNullable<MessageInput["mentions"]>) {
  return s.replace(MENTION_RE, (_, id: string) => {
    const u = mentions.find((m) => m.id === id);
    return u ? u.global_name || u.username : "";
  });
}

// Game titles contain "and" / "&" often enough that only hard separators split them
const GAME_SEPARATORS = /\n|,|;|\s\+\s/;
/** A markdown link, or a bare URL */
const LINKS_RE = /\[[^\]]+\]\(<?https?:\/\/[^)>\s]+>?\)|<?https?:\/\/[^\s>]+>?/g;

/** "[A](…) + [B](…)", "[A](…) & [B](…)": when a part links several games, each link is one */
function splitGames(value: string): string[] {
  return splitList(value, GAME_SEPARATORS).flatMap((part) => {
    const links = part.match(LINKS_RE);
    return links && links.length > 1 ? links : [part];
  });
}
const NAME_SEPARATORS = /\n|,|;|\s&\s|\s\+\s|\band\b|\s\/\s/;

function splitList(value: string, separators = NAME_SEPARATORS): string[] {
  return value
    .split(separators)
    .map((s) => s.replace(/^[-*•@+\s]+/, "").trim())
    .filter(Boolean);
}

/** "Sam (87)" / "Sam - 87" / "Sam 87" / "Sam: 87 pts" → "Sam" */
function stripScore(raw: string): string {
  const m = /^(.+?)[\s:(–-]+(-?\d+(?:\.\d+)?)\s*(?:pts?|points|vp)?\)?$/i.exec(raw.trim());
  if (m && !/^\d+$/.test(m[1].trim())) return m[1].trim();
  return raw.replace(/[()]/g, "").trim();
}

const norm = (s: string) => s.trim().toLowerCase();

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Parses the date field relative to when the message was posted. */
export function parseDate(raw: string | undefined, timestamp: string, timeZone?: string): string | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  const posted = toLocalDate(timestamp, timeZone);
  const [py, pm, pd] = posted.split("-").map(Number);

  if (/^today|tonight/.test(s)) return posted;
  if (/^yesterday|last night/.test(s)) return addDays(posted, -1);

  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);

  // US-style 10/12, 10/12/25, 10/12/2025
  m = /(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?/.exec(s);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : inferYear(py, pm, +m[1]);
    return ymd(year, +m[1], +m[2]);
  }

  // "Oct 12", "October 12th, 2025", "12 Oct"
  m = /([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/.exec(s);
  let monthIdx = m ? MONTHS.indexOf(m[1].slice(0, 3)) : -1;
  if (m && monthIdx >= 0) {
    return ymd(m[3] ? +m[3] : inferYear(py, pm, monthIdx + 1), monthIdx + 1, +m[2]);
  }
  m = /(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,})(?:,?\s+(\d{4}))?/.exec(s);
  monthIdx = m ? MONTHS.indexOf(m[2].slice(0, 3)) : -1;
  if (m && monthIdx >= 0) {
    return ymd(m[3] ? +m[3] : inferYear(py, pm, monthIdx + 1), monthIdx + 1, +m[1]);
  }

  // "Friday" / "last Friday" → most recent such day on or before the post
  const wd = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}`).test(s));
  if (wd >= 0) {
    const postedDow = new Date(Date.UTC(py, pm - 1, pd)).getUTCDay();
    return addDays(posted, -((postedDow - wd + 7) % 7));
  }

  return null;
}

/** A date without a year that's later in the calendar than the post must be last year's. */
function inferYear(postedYear: number, postedMonth: number, month: number) {
  return month > postedMonth + 1 ? postedYear - 1 : postedYear;
}

export function toLocalDate(iso: string, timeZone = "UTC") {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function ymd(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// ---------------------------------------------------------------------------
// Writing the group's template (for plays logged in the app)
// ---------------------------------------------------------------------------

/** Who won a game, for its 🏆 line */
export type GameResult = { outcome: Outcome; winners: { name: string; discordId?: string | null }[] };

export type FormattablePlay = {
  /** One or more games played together, written as "🎲: A + B", with who won each when it's known */
  games: { gameName: string; bggId?: number | null; result?: GameResult | null }[];
  playedOn: string;
  location?: string | null;
  notes?: string | null;
  players: { name: string; discordId?: string | null }[];
};

/** Renders plays in the same emoji template people post by hand, so they parse back identically. */
export function formatPlayMessage(p: FormattablePlay): string {
  const [y, m, d] = p.playedOn.split("-").map(Number);
  const tag = (pl: FormattablePlay["players"][number]) => (pl.discordId ? `<@${pl.discordId}>` : pl.name);
  return [
    `📅 **${m}/${d}/${String(y).slice(2)}**`,
    p.location && `📍 ${p.location}`,
    `🤼 ${p.players.map(tag).join(", ")}`,
    `🎲: ${p.games.map((g) => (g.bggId ? `[${g.gameName}](https://boardgamegeek.com/boardgame/${g.bggId})` : g.gameName)).join(" + ")}`,
    resultsText(p.games, tag) && `🏆 ${resultsText(p.games, tag)}`,
    p.notes && `📝 ${p.notes}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * What goes after a 🏆: who won ("Sam, Alex"), "Everyone lost" or "No winner", and with several
 * games each one's name first ("Azul: Sam · Root: Everyone lost"). Null when none is known.
 */
export function resultsText(
  games: { gameName: string; result?: GameResult | null }[],
  tag: (p: GameResult["winners"][number]) => string,
  name: (gameName: string) => string = (n) => n,
): string | null {
  const said = (r: GameResult) => (r.outcome === "lost" ? "Everyone lost" : r.outcome === "none" ? "No winner" : r.winners.length ? r.winners.map(tag).join(", ") : null);
  const known = games.flatMap((g) => (g.result && said(g.result) ? [{ g, text: said(g.result)! }] : []));
  if (!known.length) return null;
  return games.length === 1 ? known[0].text : known.map(({ g, text }) => `${name(g.gameName)}: ${text}`).join(" · ");
}
