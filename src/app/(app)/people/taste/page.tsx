import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { MeepleColor } from "@/db/enums";
import { Empty, Face, GameCover, PageHeader, Panel, Section, Skeleton, TextLink } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { MIN_EVIDENCE, type TasteInsights, getTasteInsights } from "@/lib/recommend";
import { AlikeGrid, LeaningChips, WeightChart, crowdWords } from "@/components/taste";
import { MIN_GAMES, leaningPhrase } from "@/lib/taste-insights";
import { PeopleTabs } from "../tabs";

export const metadata: Metadata = { title: "Group taste" };

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null };

export default function GroupTastePage() {
  return (
    <>
      <PageHeader title="People">
        <PeopleTabs current="taste" />
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <GroupTaste />
      </Suspense>
    </>
  );
}

/** The taste of the people of the nights someone sees: the members', or the casual night's people */
async function GroupTaste() {
  const me = await requireUser();
  const { members, insights } = await getTasteInsights(me.access === "member" ? "core" : "casual");
  return <Taste insights={insights} members={members.map((m) => ({ id: m.id, name: m.name, image: m.image, color: m.color }))} />;
}

function Taste({ insights: i, members }: { insights: TasteInsights; members: Member[] }) {
  const m = (id: string) => members.find((x) => x.id === id);
  const counted = members.filter((x) => (i.evidence[x.id] ?? 0) >= MIN_EVIDENCE);
  if (counted.length < 2) {
    return (
      <Empty>
        Group taste needs at least two people with {MIN_EVIDENCE}+ games rated or ranked. <TextLink href="/rankings/rate/quick">Quick rate</TextLink>
      </Empty>
    );
  }
  const shared = [...i.group.likes.map((l) => ({ ...l, clear: true })), ...i.group.dislikes.map((l) => ({ ...l, clear: true }))];
  const alike = i.pairs.filter((p) => p.verdict === "very alike" || p.verdict === "alike");

  return (
    <div className="space-y-10">
      <p className="max-w-2xl text-sm text-slate">
        What everyone&apos;s faces, rankings and BGG ratings say, each read against how that person usually rates. Only what the numbers back up
        is said plainly; an early sign says &ldquo;maybe&rdquo;.
      </p>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="How alike you are">
          <p className="mb-3 text-sm text-slate">
            From the games each pair has both rated. &ldquo;?&rdquo; means it could still go either way.
            {alike.length > 0 && (
              <>
                {" "}
                Most alike: {m(alike[0].a)?.name} &amp; {m(alike[0].b)?.name}.
              </>
            )}
          </p>
          <AlikeGrid people={counted} pairs={i.pairs} />
        </Section>

        <Section title="Weight">
          <p className="mb-3 text-sm text-slate">How each of you rates games by how heavy they are: above the dashed line, more than your usual.</p>
          <WeightChart people={counted} curves={counted.map((x) => ({ userId: x.id, ...(i.people[x.id]?.weight ?? { curve: [], sweetSpot: null }) }))} />
        </Section>
      </div>

      <Section title="What each of you leans toward">
        <ul className="grid gap-3 md:grid-cols-2">
          {counted.map((x) => {
            const p = i.people[x.id];
            const crowd = crowdWords(p?.crowd ?? null);
            return (
              <li key={x.id}>
                <Panel className="h-full space-y-2 p-4">
                  <div className="flex items-center gap-2">
                    <Face src={x.image} name={x.name} color={x.color} className="size-7" />
                    <span className="font-semibold">{x.name}</span>
                    <span className="tabular ml-auto text-xs text-slate">{i.evidence[x.id]} games</span>
                  </div>
                  {crowd && <p className="text-sm text-slate">{x.name} {crowd}.</p>}
                  <LeaningChips leanings={p?.leanings.slice(0, 8) ?? []} empty="Nothing stands out yet beyond chance." />
                </Panel>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Shared and split">
        {shared.length || i.group.splits.length ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Everyone leans the same way</h3>
              <LeaningChips leanings={shared} empty="Nothing yet." />
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Splits you</h3>
              {i.group.splits.length ? (
                <ul className="space-y-2 text-sm">
                  {i.group.splits.slice(0, 6).map((f) => (
                    <li key={f.key}>
                      <span className="font-medium">{leaningPhrase(f)}</span>
                      <span className="block text-xs text-slate">
                        {Object.entries(f.people)
                          .sort((a, b) => b[1].mean - a[1].mean)
                          .map(([id, v]) => `${m(id)?.name} ${v.mean > 0 ? "↑" : "↓"}`)
                          .join(", ")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Nothing yet.</Empty>
              )}
            </div>
          </div>
        ) : (
          <Empty>No mechanic, designer or theme is clearly liked or disliked by everyone yet, or splits you beyond what chance would.</Empty>
        )}
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <GameList title="Games you agree on" games={i.agreedGames} members={members} empty="No clear favorites everyone shares yet." />
        <GameList title="Games that split you" games={i.splitGames} members={members} empty="Nothing splits the group yet." />
      </div>

      <p className="text-xs text-slate">
        Based on {members.map((x) => `${x.name}'s ${i.evidence[x.id] ?? 0}`).join(", ")} games rated, ranked or rated on BGG. People with fewer
        than {MIN_EVIDENCE} don&apos;t count yet. A leaning needs {MIN_GAMES} games or more, and only one in ten of the clear ones should be
        luck, however many mechanics, designers and themes were checked. <TextLink href="/about#taste">How it works</TextLink>
      </p>
    </div>
  );
}

function GameList({ title, games, members, empty }: { title: string; games: TasteInsights["splitGames"]; members: Member[]; empty: string }) {
  return (
    <Section title={title}>
      {games.length ? (
        <ul className="space-y-2">
          {games.map(({ game, scores }) => (
            <li key={game.id}>
              <Link href={`/games/${game.id}`} className="-m-1 flex items-center gap-3 rounded-lg p-1 hover:bg-felt-soft">
                <GameCover src={game.thumbnail} name={game.name} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{game.name}</span>
                <span className="flex gap-2 text-xs">
                  {Object.entries(scores).map(([id, v]) => {
                    const who = members.find((x) => x.id === id);
                    return (
                      <span key={id} className="inline-flex items-center gap-0.5" title={`${who?.name}: ${v > 0.3 ? "above" : v < -0.3 ? "below" : "about"} their usual`}>
                        <Face src={who?.image ?? null} name={who?.name ?? "?"} color={who?.color ?? null} className="size-4" />
                        {v > 0.3 ? "▲" : v < -0.3 ? "▼" : "–"}
                      </span>
                    );
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{empty}</Empty>
      )}
    </Section>
  );
}
