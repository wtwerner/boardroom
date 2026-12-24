/**
 * Proposing and voting on a core night's games in Discord: the menu Games opens on its post, and
 * the ideas to propose from it. Only whoever opened them sees them. Pure so it can be tested;
 * discord-handlers.ts sends them and plan-store.ts saves what's picked.
 */

import { ACTION_ROW, BUTTON, COMPONENTS_V2, type Component, SECONDARY, STRING_SELECT, TEXT, escape } from "./discord-components";
import { type AppEmoji, buttonEmoji } from "./icons";
import { actionId } from "./interactions";
import { andList } from "./text";

/** The most choices Discord takes in one menu */
export const MENU_MAX = 25;
/** Menus of votes in one panel, so 100 proposals; any more are on the site */
const MENUS = 4;

export type ProposedGame = { planId: number; name: string; votes: number; mine: boolean };

const cut = (s: string) => (s.length > 100 ? `${s.slice(0, 99)}…` : s);
const voteCount = (n: number) => (n ? `${n} ${n === 1 ? "vote" : "votes"}` : "No votes yet");

/**
 * Every proposal in a menu that takes any number, with the ones they'd play picked already.
 * Choosing saves it, and the panel's updated in place. Most voted first, as on the post.
 */
export function buildGamesPanel(p: { nightId: number; title: string; games: ProposedGame[]; emoji?: AppEmoji }): { flags: number; components: Component[] } {
  const e = p.emoji ?? {};
  const sorted = [...p.games].sort((a, b) => b.votes - a.votes);
  const menus = Array.from({ length: Math.min(MENUS, Math.ceil(sorted.length / MENU_MAX)) }, (_, i) => sorted.slice(i * MENU_MAX, (i + 1) * MENU_MAX));
  const mine = p.games.filter((g) => g.mine).length;
  const said = !p.games.length
    ? "Nothing's proposed yet."
    : `Pick every game you'd play. ${mine ? `You've picked ${mine} of ${p.games.length}.` : "You haven't picked any yet."}`;
  return {
    flags: COMPONENTS_V2,
    components: [
      { type: TEXT, content: `### Games for ${escape(p.title)}\n${said}` },
      ...menus.map((games, menu) => ({
        type: ACTION_ROW,
        components: [
          {
            type: STRING_SELECT,
            custom_id: actionId({ kind: "gamesVote", nightId: p.nightId, menu }),
            placeholder: "Games you'd play",
            min_values: 0,
            max_values: games.length,
            options: games.map((g) => ({ label: cut(g.name), value: String(g.planId), description: voteCount(g.votes), default: g.mine })),
          },
        ],
      })),
      {
        type: ACTION_ROW,
        components: [{ type: BUTTON, style: SECONDARY, label: "Propose a game", custom_id: actionId({ kind: "gamesIdeas", nightId: p.nightId }), emoji: buttonEmoji(e, "playing") }],
      },
    ],
  };
}

/** The recommendations as a menu to propose any of, and how to propose something else */
export function buildIdeas(p: { nightId: number; ideas: { id: number; name: string; why: string }[]; command: string }): { content: string; components: Component[] } {
  const other = `\`/${p.command} propose\` finds any game the group has.`;
  if (!p.ideas.length) return { content: `No recommendations for this one right now. ${other}`, components: [] };
  const ideas = p.ideas.slice(0, MENU_MAX);
  return {
    content: `The best fits for who's going. Pick any to propose, with your vote on them. Something else? ${other}`,
    components: [
      {
        type: ACTION_ROW,
        components: [
          {
            type: STRING_SELECT,
            custom_id: actionId({ kind: "gamesPropose", nightId: p.nightId }),
            placeholder: "Games to propose",
            min_values: 1,
            max_values: ideas.length,
            options: ideas.map((g) => ({ label: cut(g.name), value: String(g.id), ...(g.why ? { description: cut(g.why) } : {}) })),
          },
        ],
      },
    ],
  };
}

/** What's said once games are proposed: "Proposed **Azul**, with your vote on it." */
export function proposedLine(games: { name: string; already: boolean }[]) {
  const names = (list: typeof games) => andList(list.map((g) => `**${escape(g.name)}**`));
  const fresh = games.filter((g) => !g.already);
  const had = games.filter((g) => g.already);
  return [
    fresh.length && `Proposed ${names(fresh)}, with your vote on ${fresh.length === 1 ? "it" : "them"}.`,
    had.length && `${names(had)} ${had.length === 1 ? "was" : "were"} proposed already, and your vote's on ${had.length === 1 ? "it" : "them"}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The games a menu offered, read from the message it was on: what's not picked of these is a vote taken back */
export function offeredIn(components: unknown[] | undefined, customId: string): number[] {
  for (const c of components ?? []) {
    if (!c || typeof c !== "object") continue;
    const node = c as { custom_id?: string; options?: { value: string }[]; components?: unknown[] };
    if (node.custom_id === customId) return (node.options ?? []).map((o) => Number(o.value)).filter(Number.isInteger);
    const inside = offeredIn(node.components, customId);
    if (inside.length) return inside;
  }
  return [];
}

/** Games whose names have what's typed, ones that start with it first */
export function matchGames<T extends { name: string }>(games: T[], typed: string): T[] {
  const q = typed.trim().toLowerCase();
  if (!q) return games;
  const hits = games.filter((g) => g.name.toLowerCase().includes(q));
  return [...hits.filter((g) => g.name.toLowerCase().startsWith(q)), ...hits.filter((g) => !g.name.toLowerCase().startsWith(q))];
}
