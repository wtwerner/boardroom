import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Check } from "lucide-react";
import clsx from "clsx";
import { eq } from "drizzle-orm";
import { DISCORD_SIGN_IN, NIGHT_NAMES, SITE_NAME } from "@/config";
import { db, schema } from "@/db";
import { Panel, ProgressBar, Section, Skeleton, TextLink, buttonClass } from "@/components/ui";
import { channelUrl, commandName, eventsChannel, postsNights } from "@/lib/discord";
import { discordAppUrl } from "@/lib/discord-components";
import { getPlayers, getRateableGames, getSetupStatus } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { type SetupStep, setupProgress, setupSteps } from "@/lib/setup";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { inSentence } from "@/lib/text";
import { TIER_LABEL } from "@/lib/tier";
import { tierHref } from "../rankings/tabs";
import { BgaForm, BggForm, ColorPicker, MergePlayersForm, RenamePlayerForm } from "../settings/settings-forms";

export const metadata: Metadata = { title: "Get set up" };

/**
 * Where a member gets set up, step by step: first sign-in lands here, the DM someone gets when
 * they're invited to the core group's nights links here, and Home's banner points here until it's done.
 */
export default function WelcomePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Welcome />
    </Suspense>
  );
}

async function Welcome() {
  const me = await requireUser();
  // A casual account sets up for their night: no finding themselves in past plays, no Board Game Arena
  const limited = me.access !== "member";
  const night = limited ? "casual" : "core";
  const casual = inSentence(NIGHT_NAMES.casual);
  const [status, players, [profile], rateable] = await Promise.all([
    getSetupStatus(me),
    getPlayers(),
    db.select({ bga: schema.user.bgaUsername, premium: schema.user.bgaPremium }).from(schema.user).where(eq(schema.user.id, me.id)),
    getRateableGames(me.id, me.playerId, night),
  ]);
  // Games their BGG ratings could rate for them, after a look
  const fromBgg = [...rateable.played, ...rateable.unplayed].filter((g) => g.suggested).length;
  const steps = setupSteps(status, { casual: limited });
  const progress = setupProgress(steps);
  const events = postsNights(night) ? eventsChannel(night) : null;
  const eventsUrl = events && channelUrl(events);

  const body: Record<SetupStep["key"], ReactNode> = {
    name: (
      <>
        <p>It&apos;s what everyone sees on plays, rankings and events.{DISCORD_SIGN_IN && " Signing in with Discord starts it as your Discord name, but most people here go by their first name."}</p>
        {me.playerId && <RenamePlayerForm players={[{ id: me.playerId, name: me.name }]} myPlayerId={me.playerId} label="Your name" />}
      </>
    ),
    claim: (
      <>
        <p>Old posts may list you under another name, like &ldquo;Alex&rdquo; when you signed in as &ldquo;alexb&rdquo;. Merge it into you so those plays count as yours.</p>
        <MergePlayersForm players={players.map((p) => ({ id: p.id, name: p.name, isMember: Boolean(p.userId) }))} myPlayerId={me.playerId} />
      </>
    ),
    rate: (
      <>
        <p>
          One tap per game, from {SENTIMENT_LABEL.love.emoji} to {SENTIMENT_LABEL.nope.emoji}, plus <em>Want to play</em> and 🔥{" "}
          <em>Must play</em> for the ones you want on the table next.
          {status.played > 0 ? ` ${status.played - status.unratedPlayed} of ${status.played} rated.` : " Nothing's logged with you in it yet, so this fills in after your first game."}
        </p>
        {fromBgg > 0 && (
          <p>
            Your BGG ratings suggest faces for {fromBgg === 1 ? "1 game" : `${fromBgg} games`} here. Review them in one list and rate them
            together.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {fromBgg > 0 && (
            <Link href="/rankings/rate/bgg" className={buttonClass("primary")}>
              Review BGG suggestions
            </Link>
          )}
          <Link href="/rankings/rate" className={buttonClass(status.rateDone || fromBgg > 0 ? "secondary" : "primary")}>
            Rate games
          </Link>
          <Link href="/rankings/rate/quick" className={buttonClass("ghost")}>
            Quick rate games played elsewhere
          </Link>
        </div>
      </>
    ),
    rank: (
      <>
        <p>
          Put the games you&apos;ve played in order, best first. Each one takes a few quick &ldquo;this or that?&rdquo; questions; drag to adjust.{" "}
          {TIER_LABEL.heavy} and {inSentence(TIER_LABEL.light)} are ranked separately, so there&apos;s a list for each.
        </p>
        {status.lists.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {status.lists.map((l) => (
              <Link key={l.tier} href={tierHref("/rankings/mine", l.tier)} className={buttonClass(l.done ? "secondary" : "primary", "gap-2")}>
                {l.done && <Check className="size-4" strokeWidth={3} aria-hidden />}
                Rank {inSentence(TIER_LABEL[l.tier])}
                <span className="tabular text-xs font-normal opacity-80">
                  {l.ranked} of {l.played}
                </span>
              </Link>
            ))}
          </div>
        )}
      </>
    ),
    bgg: (
      <>
        <p>
          <a href="https://boardgamegeek.com" target="_blank" rel="noreferrer" className="text-accent underline-offset-4 hover:underline">
            BoardGameGeek
          </a>{" "}
          (BGG) is where a lot of people keep track of the games they own.{" "}
          {limited
            ? `Add your username there and your games can go on the ${casual}'s bring list, so you can say you'll bring one and others can ask you to.`
            : "Add your username there and your games join the shared shelf, so the planner knows what's in reach and Discover knows what you don't need."}{" "}
          Not on BGG? Skip this one. You can also{" "}
          <TextLink href="/settings#bgg">import a CSV</TextLink> from BGG instead of a username.
        </p>
        <BggForm username={me.bggUsername} />
      </>
    ),
    bga: (
      <>
        <p>
          <a href="https://boardgamearena.com" target="_blank" rel="noreferrer" className="text-accent underline-offset-4 hover:underline">
            Board Game Arena
          </a>{" "}
          (BGA) is a different site, for playing online between game nights. If you play there, add the name you play under so the others can find
          you on the <TextLink href="/online">Online</TextLink> page.
        </p>
        <BgaForm username={profile?.bga ?? null} premium={profile?.premium ?? false} />
      </>
    ),
  };

  return (
    <div className="max-w-2xl space-y-10">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl">{/* Someone new with nothing to rate yet has nothing left to do, but hasn't set anything up either */}
          {progress.complete && status.played > 0 ? `You're set up, ${me.name}` : `Welcome, ${me.name}`}</h1>
        <p className="mt-2 text-slate">
          {limited
            ? `${SITE_NAME} is where the ${casual} gets planned: who's coming, who's bringing what, and the games people like best. A few minutes here help pick games you'll enjoy.`
            : `${SITE_NAME} keeps the group's plays, what everyone thinks of each game, and a shelf built from everyone's collections. A few minutes here make the planner and Discover's suggestions work for you.`}
        </p>
        <div className="mt-4 flex items-center gap-3 text-sm">
          <ProgressBar done={progress.done} total={progress.total} label="Setup progress" />
          <span className="tabular shrink-0 text-slate">
            {progress.complete ? "All done" : `${progress.done} of ${progress.total} done`}
          </span>
        </div>
        {progress.complete && (
          <p className="mt-3 text-sm">
            New games you play show up with a count beside <strong>Rankings</strong>, ready to place. <TextLink href="/">Go to Home</TextLink>
          </p>
        )}
      </header>

      <ol className="space-y-3">
        {steps.map((s, i) => (
          <Step key={s.key} n={i + 1} step={s}>
            {body[s.key]}
          </Step>
        ))}
      </ol>

      <Section title="Good to know">
        <Panel className="divide-y divide-line text-sm">
          <div className="space-y-3 p-4">
            <h3 className="font-semibold">Your meeple color</h3>
            <p className="text-slate">It goes beside your name on plays and rankings, and around your picture. Others can pick the same one.</p>
            <ColorPicker current={me.color} />
          </div>
          <div className="space-y-1 p-4">
            <h3 className="font-semibold">Events</h3>
            <p className="text-slate">
              {eventsUrl ? (
                <>
                  Each one is posted in{" "}
                  <a href={discordAppUrl(eventsUrl) ?? eventsUrl} className="text-accent underline-offset-4 hover:underline">
                    the events channel
                  </a>{" "}
                  in Discord, with a thread.{" "}
                  {limited ? (
                    <>
                      Tap <strong>Going</strong> on a post, or answer on <TextLink href="/events">Events</TextLink>.
                    </>
                  ) : (
                    <>
                      Tap <strong>Going</strong> on a post (or answer on <TextLink href="/events">Events</TextLink>), and make one with{" "}
                      <code className="text-xs">/{commandName()} new</code>.
                    </>
                  )}
                </>
              ) : limited ? (
                <>
                  They&apos;re on <TextLink href="/events">Events</TextLink>: say whether you&apos;re going, and what you&apos;ll bring.
                </>
              ) : (
                <>
                  They&apos;re on <TextLink href="/events">Events</TextLink>: say whether you&apos;re going, and help pick what to play.
                </>
              )}
            </p>
          </div>
          <div className="space-y-1 p-4">
            <h3 className="font-semibold">Every number explained</h3>
            <p className="text-slate">
              <TextLink href="/about">How it works</TextLink> says where rankings, percentages and the planner&apos;s picks come from.
            </p>
          </div>
        </Panel>
      </Section>
    </div>
  );
}

function Step({ n, step, children }: { n: number; step: SetupStep; children: ReactNode }) {
  return (
    <li>
      <Panel className={clsx("flex gap-3 p-4 sm:gap-4 sm:p-5", !step.done && !step.optional && "border-ink/70 shadow-token")}>
        <span
          className={clsx(
            "tabular mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold",
            step.done ? "border-felt bg-felt text-felt-ink" : "border-ink/40",
          )}
          aria-hidden
        >
          {step.done ? <Check className="size-3.5" strokeWidth={3} /> : n}
        </span>
        <div className="min-w-0 flex-1 space-y-3 text-sm">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold">
            {step.title}
            {step.optional && <span className="text-xs font-normal text-slate">Optional</span>}
            {step.done && <span className="sr-only">(done)</span>}
          </h2>
          <div className="space-y-3 text-slate [&_form]:text-ink">{children}</div>
        </div>
      </Panel>
    </li>
  );
}
