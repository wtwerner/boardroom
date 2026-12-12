/**
 * Taste in words: what someone said about a game, and why the model expects what it does.
 * Pure and client-safe, so pages and client components share it.
 */
import type { Sentiment } from "@/db/enums";
import { formatBggRating } from "./bgg-ratings";

/** What someone has said about a game, enough to put it in words */
export type SaidWords = {
  sentiment: Sentiment | null;
  /** Their own BGG rating */
  bgg: number | null;
  /** In the top or bottom part of their ranking list (high, low); null in the middle or unranked */
  rank: "high" | "low" | null;
};

/** Why the model expects what it does about one person and one game */
export type TasteReason =
  /** A game they've said something about that's like this one */
  | { kind: "similar"; gameId: number; name: string; said: SaidWords; tone: "good" | "bad" }
  /** Someone else's take on this very game */
  | { kind: "theirs"; userId: string; said: SaidWords; tone: "good" | "bad" }
  /** A designer whose games they rate well above or below their usual */
  | { kind: "designer"; designer: string; games: number; tone: "good" | "bad" }
  /** Games about as heavy as this one, which they rate above or below their usual */
  | { kind: "weight"; tone: "good" | "bad" };

/**
 * What someone said, as a verb phrase for "you" or someone named, with `it` for the game when
 * it's the object: "love" / "loves it", "rate 9 on BGG" / "rates it 9 on BGG".
 */
export function saidVerb(s: SaidWords, you: boolean, it = false): string {
  const o = it ? " it" : "";
  const v = (base: string, third: string, rest = "") => `${you ? base : third}${o}${rest}`;
  switch (s.sentiment) {
    case "love":
      return v("love", "loves");
    case "like":
      return v("like", "likes");
    case "meh":
      return v("feel lukewarm about", "feels lukewarm about");
    case "nope":
      return v("would rather not play", "would rather not play");
  }
  if (s.rank) return v("rank", "ranks", ` ${s.rank}`);
  if (s.bgg !== null) return v("rate", "rates", ` ${formatBggRating(s.bgg)} on BGG`);
  return v("have played", "has played");
}

/** Whether what someone said can be put in words that say how they feel (a face, a ranking well off the middle, a BGG rating) */
export const saysHow = (s: SaidWords) => Boolean(s.sentiment || s.rank || s.bgg !== null);

/** "Like Brass, which you love", "Alex loves it", "You rate Uwe Rosenberg's games highly", "You rate games about this heavy highly"; `who` is a name, or null for the reader */
export function describeTaste(r: TasteReason, who: string | null, nameOf: (userId: string) => string): string {
  const you = who === null;
  switch (r.kind) {
    case "similar": {
      const [before, game, after] = tasteParts(r, who, nameOf);
      return `${before}${game?.name ?? ""}${after}`;
    }
    case "theirs":
      return `${nameOf(r.userId)} ${saidVerb(r.said, false, true)}`;
    case "designer":
      return r.tone === "good"
        ? `${you ? "You rate" : `${who} rates`} ${r.designer}'s games highly (${r.games})`
        : `${you ? "You rate" : `${who} rates`} ${r.designer}'s games below ${you ? "your" : "their"} average (${r.games})`;
    case "weight":
      return r.tone === "good"
        ? `${you ? "You rate" : `${who} rates`} games about this heavy highly`
        : `${you ? "You rate" : `${who} rates`} games about this heavy below ${you ? "your" : "their"} average`;
  }
}

/** How the site shows the taste model's guesses, as the group set it (GUESS_SHOWN in src/config.ts) */
export type GuessShown = "average" | "faces";

/** The odds of each face, from taste-model's faceOdds */
export type FaceOdds = Record<Sentiment, number>;

/**
 * The number a guess shows: the chance it beats their average game, or the chance they'd love it.
 * Without odds (someone the planner only knows a ranking for), the chance stands in.
 */
export const shownChance = (f: { chance: number; odds?: FaceOdds }, shown: GuessShown) => (shown === "faces" && f.odds ? f.odds.love : f.chance);

/** What that number is: "chance it beats their average", "chance you'll love it" */
export const shownLabel = (shown: GuessShown, you = false) =>
  shown === "faces" ? `chance ${you ? "you'll" : "they'll"} love it` : `chance it beats ${you ? "your" : "their"} average`;

/** How sure a guess is, in words, from taste-model's `known` (0 = nothing to go on, 1 = certain) */
export const sureness = (known: number) => (known >= 0.35 ? "good guess" : known >= 0.15 ? "fair guess" : "rough guess");

/**
 * describeTaste around the game it names, so a page can link it: ["Like ", Brass, ", which you
 * love"]. A reason that names no game is all in the first part.
 */
export function tasteParts(r: TasteReason, who: string | null, nameOf: (userId: string) => string): [before: string, game: { id: number; name: string } | null, after: string] {
  if (r.kind !== "similar") return [describeTaste(r, who, nameOf), null, ""];
  const you = who === null;
  return ["Like ", { id: r.gameId, name: r.name }, `, which ${you ? "you" : who} ${saidVerb(r.said, you)}`];
}
