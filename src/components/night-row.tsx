import Link from "next/link";
import clsx from "clsx";
import { CASUAL_NIGHT, NIGHT_NAMES, NIGHT_TITLES, TIME_ZONE } from "@/config";
import type { MeepleColor, Night } from "@/db/enums";
import type { NightDetail } from "@/lib/events";
import { isToday, nightWhen, soonLabel } from "@/lib/nights";
import { ownName } from "@/lib/night-title";
import { ChevronRight, Repeat as RepeatIcon } from "lucide-react";
import { type RepeatRule, ruleLabel } from "@/lib/repeat";
import { Face, GameCover, Meeple } from "./ui";

/** A calendar-page date, in the night's color. `weekday` keeps the weekday for a date in another year, where its year would go. */
export function DateBadge({ iso, night, size = "md", weekday = false }: { iso: string; night: Night; size?: "sm" | "md" | "lg"; weekday?: boolean }) {
  const when = nightWhen(iso, TIME_ZONE);
  // A night from another year shows the year where the weekday goes
  const otherYear = !weekday && when.year !== nightWhen(new Date().toISOString(), TIME_ZONE).year;
  return (
    <span
      className={clsx(
        "grid shrink-0 place-items-center content-center rounded-lg border-t-4 bg-table text-center leading-none ring-1 ring-line",
        night === "casual" ? "border-night-casual" : "border-night-core",
        size === "lg" ? "size-18" : size === "md" ? "size-14" : "size-12 border-t-[3px]",
      )}
    >
      <span className="text-[0.65rem] font-semibold tracking-wider text-slate">{size === "sm" ? when.weekday.toUpperCase() : when.month}</span>
      <span className={clsx("font-display", size === "lg" ? "text-3xl" : size === "md" ? "text-2xl" : "text-xl")}>{when.day}</span>
      {size !== "sm" && <span className="text-[0.65rem] text-slate">{otherYear ? when.year : when.weekday}</span>}
    </span>
  );
}

/**
 * When a night starts, said as "Tonight" when it's close: today's in a highlighted pill, the
 * days either side as a word, and otherwise `date` ("Thu"). `keepDate` shows the date beside the
 * word too, where there's no date badge to read it from. The full date shows on hover.
 */
export function NightWhen({ iso, soon, date, keepDate = false }: { iso: string; soon: string | null; date: string; keepDate?: boolean }) {
  const when = nightWhen(iso, TIME_ZONE);
  return (
    <time dateTime={iso} title={`${when.label}, ${when.time}`}>
      {isToday(soon) ? (
        <span className="mr-1.5 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-card">{soon}</span>
      ) : (
        soon && <span className="font-medium text-ink">{keepDate ? `${soon} · ` : `${soon} `}</span>
      )}
      {(!soon || keepDate) && `${date} `}
      {when.time}
    </time>
  );
}

/** A night that's on: a live dot and "Happening now", wherever the night shows */
export function OnNow({ className }: { className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full bg-meeple-red/15 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-ink", className)}>
      <span className="relative flex size-2" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-meeple-red opacity-75 motion-reduce:animate-none" />
        <span className="relative inline-flex size-2 rounded-full bg-meeple-red" />
      </span>
      Happening now
    </span>
  );
}

/** It's started and isn't over: what's played is logged as it goes */
export const isOn = (n: { started: boolean; past: boolean }) => n.started && !n.past;

/** Which kind of night, for a group that has two */
export function NightTag({ night, className }: { night: Night; className?: string }) {
  if (!CASUAL_NIGHT && night === "core") return null;
  return (
    <span
      className={clsx(
        "rounded-full px-2 py-0.5 font-sans text-xs font-medium whitespace-nowrap text-ink",
        night === "casual" ? "bg-night-casual/20" : "bg-night-core/15",
        className,
      )}
    >
      {NIGHT_NAMES[night]}
    </span>
  );
}

/**
 * What to call a night beside its date badge, which already says when: the name someone gave it,
 * or its kind of night ("10/29/26 Game Night" says no more than the badge and the kind do)
 */
export function nightName(n: { title: string; night: Night; date: string | null }) {
  return ownName(n.title, NIGHT_TITLES[n.night], n.date, NIGHT_NAMES[n.night]) ?? NIGHT_NAMES[n.night];
}

/** That an event repeats, as a symbol that says how when pointed at ("Repeats every week") */
export function RepeatMark({ rule, date, className }: { rule: RepeatRule; date: string; className?: string }) {
  const label = `Repeats ${ruleLabel(rule, date).replace(/^Every/, "every")}`;
  return (
    <span role="img" aria-label={label} title={label} className={clsx("inline-flex shrink-0 text-slate", className)}>
      <RepeatIcon className="size-4" aria-hidden />
    </span>
  );
}

/** A night's name and, when the name is its own rather than its kind, which kind it is, and that it repeats */
export function NightTitle({ n, className }: { n: { title: string; night: Night; date: string | null; rule?: RepeatRule | null; slot?: string | null }; className?: string }) {
  const own = ownName(n.title, NIGHT_TITLES[n.night], n.date, NIGHT_NAMES[n.night]);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={className ?? "font-display text-lg leading-tight"}>{own ?? NIGHT_NAMES[n.night]}</span>
      {own && <NightTag night={n.night} />}
      {n.rule && n.slot && <RepeatMark rule={n.rule} date={n.slot} />}
    </span>
  );
}

/** Where a night's planning stands, in a line, or once it's on, what's been played so far */
function nightStatus(n: NightDetail, names: Record<string, string>) {
  if (isOn(n)) {
    const games = [...new Set(n.plays.map((p) => p.name))];
    return games.length ? { text: `Played so far: ${games.join(", ")}`, done: true } : { text: "Nothing logged yet", done: false };
  }
  // At tables: what each is playing
  if (n.tables.length) {
    const open = n.tables.filter((t) => !t.game).length;
    const playing = [...new Set(n.tables.flatMap((t) => (t.game ? [t.game.name] : [])))];
    const parts = [...playing, ...(open ? [`${open} to decide`] : [])];
    return { text: `${n.tables.length} ${n.tables.length === 1 ? "table" : "tables"}: ${parts.join(", ")}`, done: open === 0 };
  }
  if (n.night === "core") {
    const chosen = n.games.find((g) => g.chosen);
    const goingMembers = new Set(n.going.flatMap((a) => (a.userId ? [a.userId] : [])));
    if (chosen) {
      const prepped = chosen.readyUserIds.filter((id) => goingMembers.has(id)).length;
      return { text: `✓ ${chosen.game.name} · ${prepped}/${goingMembers.size} prepped`, done: true };
    }
    if (n.games.length === 0) return { text: "No game picked yet", done: false };
    const [top] = [...n.games].sort((a, b) => b.votes.length - a.votes.length);
    return {
      text: `${n.games.length} proposed · ${top.game.name} leads with ${top.votes.length} ${top.votes.length === 1 ? "vote" : "votes"}`,
      done: false,
    };
  }
  if (n.games.length === 0) return { text: "Nothing on the bring list yet", done: false };
  const bringers = [...new Set(n.games.flatMap((g) => (g.bringerId ? [names[g.bringerId] ?? "Someone"] : [])))];
  return { text: `${n.games.length} ${n.games.length === 1 ? "game" : "games"} coming${bringers.length ? ` from ${bringers.join(", ")}` : ""}`, done: true };
}

/** One night in the agenda: when, where, who's going, and where planning stands (or, once it's happened, who came and what was played) */
export function NightRow({ n, colors, names }: { n: NightDetail; colors: Record<string, MeepleColor | null>; names: Record<string, string> }) {
  if (n.past)
    return (
      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <PastRow n={n} />
      </div>
    );
  const when = nightWhen(n.startsAt, TIME_ZONE);
  const soon = soonLabel(n.startsAt, TIME_ZONE);
  const on = isOn(n);
  const status = nightStatus(n, names);
  const members = n.going.filter((a) => a.userId);
  const others = n.going.length - members.length + n.guests;
  return (
    <Link
      href={`/events/${n.id}`}
      className={clsx(
        "flex items-start gap-4 rounded-xl border bg-card p-3 hover:border-ink/40 hover:bg-felt-soft/40",
        on ? "border-meeple-red/60 ring-1 ring-meeple-red/30" : isToday(soon) ? "border-accent/70" : "border-line",
      )}
    >
      <DateBadge iso={n.startsAt} night={n.night} />
      <span className="min-w-0 flex-1 space-y-1">
        <NightTitle n={n} />
        <span className="block text-sm text-slate">
          {on ? (
            <>
              <OnNow className="mr-1.5" />
              since {when.time}
            </>
          ) : (
            <NightWhen iso={n.startsAt} soon={soon} date={when.weekday} />
          )}
          {n.location && ` · ${n.location}`}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1" title={n.going.map((a) => a.name).join(", ")}>
            {members.map((a, i) => (
              <Meeple key={`${i}-${a.name}`} color={colors[a.userId!] ?? null} />
            ))}
            <span className="tabular ml-0.5">
              {n.going.length + n.guests}
              {n.capacity ? `/${n.capacity}` : ""} going
              {others > 0 && members.length > 0 ? ` (${others} ${others === 1 ? "guest" : "guests"})` : ""}
              {n.maybe.length > 0 && `, ${n.maybe.length} maybe`}
            </span>
          </span>
          <span className={clsx(status.done ? "font-medium text-ink" : "text-slate")}>{status.text}</span>
        </span>
      </span>
    </Link>
  );
}

/**
 * A night that's happened, in a line: what was played, with its boxes, and who came. Its own
 * name, when it has one, and its kind and place go under. The night's page has the rest.
 */
export function PastRow({ n }: { n: NightDetail }) {
  const came = [...new Map(n.plays.flatMap((p) => p.players).map((s) => [s.playerId, s])).values()];
  const games = [...new Map(n.plays.map((p) => [p.gameId ?? p.name, p])).values()];
  const own = ownName(n.title, NIGHT_TITLES[n.night], n.date, NIGHT_NAMES[n.night]);
  const about = [own, (CASUAL_NIGHT || !own) && NIGHT_NAMES[n.night], n.location].filter(Boolean).join(" · ");
  return (
    <Link href={`/events/${n.id}`} className="group flex items-center gap-3 px-3 py-2.5 hover:bg-felt-soft/40 sm:gap-4">
      <DateBadge iso={n.startsAt} night={n.night} size="sm" />
      {/* The first game's box, and how many more were played */}
      <span className="relative shrink-0 max-sm:hidden" aria-hidden>
        {games.length > 0 ? <GameCover src={games[0].thumbnail} name={games[0].name} size="sm" /> : <span className="block size-10" />}
        {games.length > 1 && (
          <span className="tabular absolute -right-1.5 -bottom-1.5 rounded-full bg-ink px-1.5 text-[0.65rem] leading-4 font-semibold text-card ring-2 ring-card">+{games.length - 1}</span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold group-hover:underline underline-offset-4">
          {games.length ? games.map((g) => g.name).join(", ") : <span className="font-normal text-slate">Nothing logged</span>}
        </span>
        <span className="flex items-center gap-1.5 text-sm text-slate">
          {n.rule && n.slot && <RepeatMark rule={n.rule} date={n.slot} className="[&>svg]:size-3.5" />}
          <span className="truncate">{about}</span>
        </span>
      </span>
      {came.length > 0 && (
        <span role="img" aria-label={`${came.length} came: ${came.map((s) => s.name).join(", ")}`} title={came.map((s) => s.name).join(", ")} className="flex shrink-0 items-center">
          <span className="flex -space-x-1.5 max-sm:hidden">
            {came.slice(0, 6).map((s) => (
              <Face key={s.playerId} src={null} name={s.name} color={s.color} className="size-6 ring-2 ring-card" />
            ))}
          </span>
          <span className="tabular ml-1.5 text-sm text-slate sm:hidden">{came.length} came</span>
          {came.length > 6 && <span className="tabular ml-1 text-xs text-slate max-sm:hidden">+{came.length - 6}</span>}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-slate" aria-hidden />
    </Link>
  );
}
