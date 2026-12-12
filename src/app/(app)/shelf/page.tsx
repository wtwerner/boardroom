import type { Metadata } from "next";
import { Suspense } from "react";
import { CASUAL_NIGHT, GUESS_SHOWN, NIGHT_NAMES, SHOW_BGG_RATINGS } from "@/config";
import { shownChance, shownLabel } from "@/lib/taste-words";
import { Empty, PageHeader, Skeleton, TextLink } from "@/components/ui";
import { nightsFor, requireUser } from "@/lib/session";
import { getBgaByBggId, getMembers, getSavedFilters, getShelf, getWholeShelf } from "@/lib/queries";
import { type Played, groupToken } from "@/lib/shelf-filter";
import { getPlannerTaste, getShelfOfShame } from "@/lib/recommend";
import { inSentence } from "@/lib/text";
import { newOnShelf } from "@/lib/new-on-shelf";
import { localDate } from "@/lib/nights";
import { ShelfBrowser } from "./shelf-browser";

export const metadata: Metadata = { title: "Shelf" };

export default function ShelfPage() {
  return (
    <>
      <PageHeader title="Shelf" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Shelf />
      </Suspense>
    </>
  );
}

/**
 * Everyone's games, members' and casual accounts' alike, so anyone can see what the whole group
 * owns, with a search kept in the address (shelf-filter.ts) so it can be shared or saved. Whose
 * games and who's playing can be a group: the casual night's regulars or, for members, the core
 * group. A casual account never sees the core group named.
 */
async function Shelf() {
  const me = await requireUser();
  const member = me.access === "member";
  const [{ games, people, regulars }, bga, members, coreShelf, saved] = await Promise.all([
    getWholeShelf(),
    member ? getBgaByBggId() : null,
    member ? getMembers() : [],
    // The shelf of shame is the core group's: owned by members, unplayed together, scored against their taste
    member ? getShelf() : [],
    getSavedFilters(me.id),
  ]);
  if (games.length === 0) {
    return (
      <Empty>
        The shelf is empty. <TextLink href="/settings#bgg">Add your BGG collection</TextLink> to start it.
      </Empty>
    );
  }
  const [shame, taste] = await Promise.all([
    coreShelf.length ? getShelfOfShame(Infinity, coreShelf) : [],
    // Everyone's taste, as an event's planner has it, for putting first what suits whoever's picked as playing
    getPlannerTaste(games.map((g) => g.id), "casual"),
  ]);
  const pickable = new Set(people.map((p) => p.id));
  const round = (n: number) => Math.round(n * 1000) / 1000;
  // Short, for the page: [chance, the number shown, how sure], for the people this person can pick
  const tasteFor = Object.fromEntries(
    Object.entries(taste).map(([id, each]) => [
      id,
      Object.fromEntries(
        Object.entries(each)
          .filter(([u]) => pickable.has(u))
          .map(([u, t]) => [u, [round(t.chance), round(shownChance(t, GUESS_SHOWN)), round(t.known ?? 1)] as [number, number, number]]),
      ),
    ]),
  );
  const groups = [
    ...(member && CASUAL_NIGHT ? [{ token: groupToken("core"), label: `${NIGHT_NAMES.core} group`, ownerIds: members.map((m) => m.id) }] : []),
    ...(CASUAL_NIGHT ? [{ token: groupToken("casual"), label: `${NIGHT_NAMES.casual} regulars`, ownerIds: regulars }] : []),
  ];
  // The nights this person sees: a casual account never sees the core group's named
  const nights = CASUAL_NIGHT ? nightsFor(me) : [];
  const playedOptions: { value: Played; label: string }[] = [
    { value: "yes", label: "Played together" },
    { value: "never", label: "Never played together" },
    ...nights.flatMap((n) => [
      { value: n, label: `Played at ${inSentence(NIGHT_NAMES[n])}` },
      { value: `new-${n}` as const, label: `New to ${inSentence(NIGHT_NAMES[n])}` },
    ]),
  ];

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate">
        Everyone&apos;s games. Narrow it to how many are playing, how long you have and who&apos;s coming, then share the link: it opens the
        same search for anyone.
      </p>
      <ShelfBrowser
        games={games}
        onBga={bga ? games.filter((g) => bga.has(g.id)).map((g) => g.id) : []}
        members={people}
        groups={groups}
        playedOptions={playedOptions}
        nightNames={{ core: member ? inSentence(NIGHT_NAMES.core) : "", casual: inSentence(NIGHT_NAMES.casual) }}
        myId={me.id}
        // A link from someone else, or a search saved before, can name what this person can't pick: that drops out
        allowed={{ people: [...people.map((p) => p.id), ...groups.map((g) => g.token)], played: playedOptions.map((o) => o.value), shame: shame.length > 0 }}
        saved={saved}
        // Best bets first; the chance is null when nobody has enough ratings for a guess
        shame={shame.map((g) => ({ id: g.id, chance: g.group.of ? g.group.shown : null }))}
        chanceLabel={shownLabel(GUESS_SHOWN)}
        // Everyone with an account has a People page
        linkIds={people.map((m) => m.id)}
        showBgg={SHOW_BGG_RATINGS}
        taste={tasteFor}
        newOnShelf={newOnShelf(games).map((g) => ({ id: g.id, date: localDate(new Date(g.added.at)) }))}
      />
    </div>
  );
}
