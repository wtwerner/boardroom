import "server-only";
import { NIGHT_NAMES, TIME_ZONE } from "@/config";
import { db, schema } from "@/db";
import type { NightDetail } from "./events";
import { PICKER_START, isLegacy, scoreNight } from "./night";
import { tableFor } from "./nights";
import { getBggFacts, getMembers, getPlayedBy, getShelf, getTieredRankingLists } from "./queries";
import { getPlannerTaste } from "./recommend";

/** Everything an event's recommendations are scored from, for its page and for Discord */
export async function loadPicks(n: NightDetail) {
  const table = tableFor(n.going, n.guests);
  const [[everything, shelf, taste, bgg, members], rankings, opinions, playedBy] = await Promise.all([
    // Every account's games, with recency and "never played" from this kind of night's plays only,
    // kept to the night's people (below): its crowd, and anyone with an account who's coming
    Promise.all([getShelf({ night: n.night, everyone: true }), getMembers(n.night), getMembers("casual")]).then(async ([all, crowd, accounts]) => {
      const ids = new Set([...crowd.map((m) => m.id), ...table.memberIds]);
      const theirs = all.flatMap((g) => {
        const ownerIds = g.ownerIds.filter((id) => ids.has(id));
        return ownerIds.length ? [{ ...g, ownerIds }] : [];
      });
      const s = theirs.filter((g) => !isLegacy(g));
      // Everyone's taste: the planner scores for whoever's coming, whatever their account
      const gameIds = s.map((g) => g.id);
      const [taste, bgg] = await Promise.all([getPlannerTaste(gameIds, "casual"), getBggFacts(gameIds)]);
      return [theirs, s, taste, bgg, accounts.filter((m) => ids.has(m.id))] as const;
    }),
    // Whoever's coming counts, whatever their account; the planner keeps to the ones coming
    getTieredRankingLists("casual"),
    db.select().from(schema.opinion),
    getPlayedBy(),
  ]);
  return {
    /** Who's going, as the planner counts them */
    table,
    /** Every game the night's people own */
    everything,
    members,
    games: shelf.map((g) => ({
      id: g.id,
      name: g.name,
      thumbnail: g.thumbnail,
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      bestPlayers: g.bestPlayers,
      notRecommendedPlayers: g.notRecommendedPlayers,
      minPlaytime: g.minPlaytime,
      maxPlaytime: g.maxPlaytime,
      weight: g.weight,
      ownerIds: g.ownerIds,
      lastPlayedOn: g.lastPlayed,
      playCount: g.plays,
      playedBy: playedBy.get(g.id) ?? [],
      added: g.added,
    })),
    opinions: opinions.map((o) => ({ userId: o.userId, gameId: o.gameId, sentiment: o.sentiment, wantToPlay: o.wantToPlay, mustPlay: o.mustPlay })),
    rankings: [rankings.heavy, rankings.light],
    taste,
    bggRatings: bgg.ratings,
    bggPlays: bgg.plays,
    today: new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE }),
  };
}

/** The event page's recommendations as they start out, best first, without the games on the night already */
export async function topPicks(n: NightDetail, limit: number) {
  const p = await loadPicks(n);
  const start = PICKER_START[n.night];
  // As on the page: with nobody going yet, it's for everyone who might
  const present = n.going.length + n.guests > 0 ? p.table : { memberIds: p.members.map((m) => m.id), others: start.others };
  const on = new Set(n.games.map((g) => g.game.id));
  return scoreNight({
    games: p.games,
    opinions: p.opinions,
    rankings: p.rankings,
    taste: p.taste,
    bggRatings: p.bggRatings,
    bggPlays: p.bggPlays,
    presentUserIds: present.memberIds,
    names: Object.fromEntries(p.members.map((m) => [m.id, m.name])),
    playerCount: present.memberIds.length + present.others,
    minutes: start.minutes,
    minWeight: start.minWeight,
    maxWeight: start.maxWeight,
    ownedByPresentOnly: true,
    night: n.night,
    nightName: NIGHT_NAMES[n.night],
    today: p.today,
  })
    .filter((s) => !on.has(s.game.id))
    .slice(0, limit);
}
