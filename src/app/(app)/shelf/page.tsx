import type { Metadata } from "next";
import { Suspense } from "react";
import { CASUAL_NIGHT, NIGHT_NAMES, SHOW_BGG_RATINGS } from "@/config";
import { Empty, PageHeader, Skeleton, TextLink } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getBgaByBggId, getMembers, getSavedFilters, getShelf, getWholeShelf } from "@/lib/queries";
import { type Played, type ShelfFilter, groupToken, parseFilter } from "@/lib/shelf-filter";
import { NIGHTS } from "@/db/enums";
import { getShelfOfShame } from "@/lib/recommend";
import { inSentence } from "@/lib/text";
import { ShelfBrowser } from "./shelf-browser";

export const metadata: Metadata = { title: "Shelf" };

export default function ShelfPage(props: PageProps<"/shelf">) {
  return (
    <>
      <PageHeader title="Shelf" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Shelf searchParams={props.searchParams} />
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
async function Shelf({ searchParams }: { searchParams: PageProps<"/shelf">["searchParams"] }) {
  const me = await requireUser();
  const params = await searchParams;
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
  const shame = coreShelf.length ? await getShelfOfShame(Infinity, coreShelf) : [];
  const groups = [
    ...(member && CASUAL_NIGHT ? [{ token: groupToken("core"), label: `${NIGHT_NAMES.core} group`, ownerIds: members.map((m) => m.id) }] : []),
    ...(CASUAL_NIGHT ? [{ token: groupToken("casual"), label: `${NIGHT_NAMES.casual} regulars`, ownerIds: regulars }] : []),
  ];
  // The nights this person sees: a casual account never sees the core group's named
  const nights = CASUAL_NIGHT ? NIGHTS.filter((n) => member || n === "casual") : [];
  const playedOptions: { value: Played; label: string }[] = [
    { value: "yes", label: "Played together" },
    { value: "never", label: "Never played together" },
    ...nights.flatMap((n) => [
      { value: n, label: `Played at ${inSentence(NIGHT_NAMES[n])}` },
      { value: `new-${n}` as const, label: `New to ${inSentence(NIGHT_NAMES[n])}` },
    ]),
  ];

  // A link from someone else can name people or groups this person can't pick, or a night they can't see: those drop out
  const known = new Set([...people.map((p) => p.id), ...groups.map((g) => g.token)]);
  const asked = parseFilter(params);
  const initial: ShelfFilter = {
    ...asked,
    owners: asked.owners.filter((id) => known.has(id)),
    with: asked.with.filter((id) => known.has(id)),
    played: playedOptions.some((o) => o.value === asked.played) ? asked.played : null,
    shame: asked.shame && shame.length > 0,
    sort: asked.sort === "bet" && !(asked.shame && shame.length > 0) ? "name" : asked.sort,
  };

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
        initial={initial}
        saved={saved}
        // Best bets first; the chance is null when nobody has enough ratings for a guess
        shame={shame.map((g) => ({ id: g.id, chance: g.group.of ? g.group.chance : null }))}
        // Everyone with an account has a People page
        linkIds={people.map((m) => m.id)}
        showBgg={SHOW_BGG_RATINGS}
      />
    </div>
  );
}
