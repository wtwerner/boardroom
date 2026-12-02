"use client";

import { useOptimistic, useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import clsx from "clsx";
import type { MeepleColor, RsvpStatus } from "@/db/enums";
import type { Attendee } from "@/lib/rsvp";
import { MAX_GUESTS } from "@/lib/rsvp";
import { serverPeopleFor, setMyTimes, setOthersComing, setRsvp } from "@/app/actions";
import { hereLabel } from "@/lib/clock";
import { Face, ProgressBar, buttonClass } from "@/components/ui";
import { AnswerChoice } from "@/components/rsvp-buttons";

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null; playerName: string | null };
type Player = { id: number; name: string; label?: string };

/** One list of answers: a heading with its count, then each person with their face */
function Group({ label, people, members, faded = false }: { label: string; people: Attendee[]; members: Map<string, Member>; faded?: boolean }) {
  if (!people.length) return null;
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-semibold text-slate">{label}</h3>
      <ul className={clsx("flex flex-wrap gap-x-3 gap-y-1.5", faded && "opacity-75")}>
        {people.map((a) => {
          const m = a.userId ? members.get(a.userId) : undefined;
          return (
            <li key={a.playerId} className="flex items-center gap-1.5 text-sm" title={a.userId ? undefined : "Not signed up here"}>
              <Face src={m?.image ?? null} name={a.name} color={m?.color ?? null} className="size-6" />
              {a.name}
              {a.guests ? <span className="tabular text-slate">+{a.guests}</span> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * When I'll be there, for a long event with tables: the whole time unless I say otherwise, so
 * tables know who's still around. Closed, it's one line; Change opens the two times.
 */
function MyTimes({ nightId, arrives, leaves }: { nightId: number; arrives: string | null; leaves: string | null }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(arrives ?? "");
  const [until, setUntil] = useState(leaves ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (times: { arrives: string | null; leaves: string | null }) =>
    start(async () => {
      const res = await setMyTimes(nightId, times);
      setError(res.ok ? null : res.error);
      if (res.ok) setOpen(false);
    });
  if (!open) {
    return (
      <div className="flex items-center justify-between gap-3">
        <span>There {hereLabel(arrives, leaves) ?? "the whole time"}</span>
        <button type="button" onClick={() => setOpen(true)} aria-label="Change when you're there" className={buttonClass("ghost", "px-2 py-1 text-sm")}>
          Change
        </button>
      </div>
    );
  }
  const field = "w-full rounded-lg border border-line bg-table px-2.5 py-1.5 text-base sm:text-sm";
  return (
    <form
      className="space-y-2.5 rounded-lg border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save({ arrives: from || null, leaves: until || null });
      }}
    >
      <div className="grid grid-cols-2 gap-2.5">
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Getting there</span>
          <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className={field} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-medium">Leaving</span>
          <input type="time" value={until} onChange={(e) => setUntil(e.target.value)} className={field} />
        </label>
      </div>
      {error && <p className="text-sm text-meeple-red">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={pending} onClick={() => save({ arrives: null, leaves: null })} className={buttonClass("ghost", "px-2.5 py-1.5")}>
          The whole time
        </button>
        <button type="submit" disabled={pending} className={buttonClass("primary", "px-3 py-1.5")}>
          Save
        </button>
      </div>
    </form>
  );
}

/** The picker's value for naming someone who isn't a player yet */
const NEW = -1;
const IN_DISCORD = -2;

const ANSWERS: { status: RsvpStatus; label: string }[] = [
  { status: "going", label: "Going" },
  { status: "maybe", label: "Maybe" },
  { status: "declined", label: "Can't make it" },
];

/** Who's coming: my answer and who I'm bringing, everyone's answers, and others counted by hand. Answered here or in Discord. */
export function People(props: {
  nightId: number;
  going: Attendee[];
  maybe: Attendee[];
  declined: Attendee[];
  /** Said they're going once the seats were full: in line for one */
  waitlist: Attendee[];
  guests: number;
  othersComing: number;
  capacity: number | null;
  members: Member[];
  players: Player[];
  myPlayerId: number | null;
  /** Whether people in the Discord server who aren't on the list can be picked */
  inDiscord: boolean;
  /** A long event with tables: people say when they'll be there */
  askTimes?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const byUser = new Map(props.members.map((m) => [m.id, m]));
  const all = [...props.going, ...props.waitlist, ...props.maybe, ...props.declined];
  const mine = all.find((a) => a.playerId === props.myPlayerId);
  const waiting = mine ? props.waitlist.includes(mine) : false;
  const myStatus: RsvpStatus | null = !mine ? null : props.going.includes(mine) || waiting ? "going" : props.maybe.includes(mine) ? "maybe" : "declined";
  const count = props.going.length + props.guests;

  // My answer shows the moment it's tapped; the page catches up once it's saved
  const [shownStatus, setShownStatus] = useOptimistic<RsvpStatus | null>(myStatus);
  const answer = (status: RsvpStatus | null, opts?: { guests?: number; playerId?: number; name?: string; isNew?: boolean; discordId?: string }) =>
    start(async () => {
      // My own answer (not someone else's) shows the moment it's tapped
      if (!opts?.playerId && opts?.name === undefined && !opts?.discordId) setShownStatus(status);
      const res = await setRsvp(props.nightId, status, opts);
      setError(res.ok ? null : res.error);
    });

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h2 className="font-wide text-lg">Are you coming?</h2>
        <AnswerChoice
          wide
          value={shownStatus}
          disabled={pending}
          onChange={(status) => answer(status)}
        />
        {mine && myStatus !== "declined" && (
          <Stepper label="Guests you're bringing" value={mine.guests ?? 0} max={MAX_GUESTS} disabled={pending} onChange={(guests) => answer(myStatus, { guests })} />
        )}
        {props.askTimes && mine && myStatus === "going" && <MyTimes nightId={props.nightId} arrives={mine.arrives ?? null} leaves={mine.leaves ?? null} />}
      </div>
      {waiting && <p className="text-slate">Every seat&apos;s taken, so you&apos;re in line for one. If someone drops out, you&apos;re going.</p>}
      {error && <p className="text-meeple-red">{error}</p>}

      <div className="space-y-4 border-t border-line pt-4">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold">
              Going <span className="tabular font-normal text-slate">· {props.capacity ? `${count} of ${props.capacity} seats` : count}</span>
            </h3>
            {props.capacity ? <span className="text-sm text-slate">{count >= props.capacity ? "Full" : `${props.capacity - count} left`}</span> : null}
          </div>
          {props.capacity ? <ProgressBar done={Math.min(count, props.capacity)} total={props.capacity} label="Seats taken" className="mb-2.5 h-1.5" /> : null}
          {props.going.length ? (
            <ul className="space-y-1.5">
              {props.going.map((a) => {
                const m = a.userId ? byUser.get(a.userId) : undefined;
                return (
                  <li key={a.playerId} className="flex items-center gap-2 text-sm" title={a.userId ? undefined : "Not signed up here"}>
                    <Face src={m?.image ?? null} name={a.name} color={m?.color ?? null} className="size-7" />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {a.name}
                      {a.playerId === props.myPlayerId && <span className="font-normal text-slate"> (you)</span>}
                    </span>
                    {props.askTimes && hereLabel(a.arrives, a.leaves) && <span className="shrink-0 text-slate">{hereLabel(a.arrives, a.leaves)}</span>}
                    {a.guests ? <span className="tabular text-slate">+{a.guests}</span> : null}
                  </li>
                );
              })}
              {props.othersComing > 0 && <li className="pl-9 text-sm text-slate">and {props.othersComing} more, not named</li>}
            </ul>
          ) : (
            <p className="text-sm text-slate">Nobody yet</p>
          )}
        </div>
        <Group label={`Waiting for a seat · ${props.waitlist.length}`} people={props.waitlist} members={byUser} faded />
        <Group label={`Maybe · ${props.maybe.length}`} people={props.maybe} members={byUser} faded />
        <Group label={`Can't make it · ${props.declined.length}`} people={props.declined} members={byUser} faded />
      </div>

      <div className="flex flex-col gap-3 border-t border-line pt-4 text-sm">
        <Stepper label="Others coming who aren't listed" value={props.othersComing} max={20} disabled={pending} onChange={(n) => start(async () => void (await setOthersComing(props.nightId, n)))} />
        <ForSomeoneElse
          nightId={props.nightId}
          players={props.players}
          myPlayerId={props.myPlayerId}
          inDiscord={props.inDiscord}
          disabled={pending}
          onAnswer={(who, status) => answer(status, who)}
        />
      </div>
    </div>
  );
}

function Stepper({ label, value, max, disabled, onChange }: { label: string; value: number; max: number; disabled: boolean; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex-1">{label}</span>
      <button type="button" aria-label="One fewer" disabled={disabled || value === 0} onClick={() => onChange(value - 1)} className={buttonClass("secondary", "size-8 p-0")}>
        <Minus className="size-4" />
      </button>
      <span className="tabular w-5 text-center font-medium" aria-live="polite">
        {value}
      </span>
      <button type="button" aria-label="One more" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className={buttonClass("secondary", "size-8 p-0")}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

/**
 * A picked player, someone new by name (`isNew` when a listed player has that name too), or
 * someone picked from the Discord server, whose player is found or made and linked to them
 */
type Who = { playerId: number } | { name: string; isNew: boolean } | { discordId: string };
type ServerPerson = { id: string; name: string; username: string };

/** Answer for someone who said so in chat, who can't use the buttons, or who isn't on Boardroom or in Discord yet */
function ForSomeoneElse({
  nightId,
  players,
  myPlayerId,
  inDiscord,
  disabled,
  onAnswer,
}: {
  nightId: number;
  players: Player[];
  myPlayerId: number | null;
  inDiscord: boolean;
  disabled: boolean;
  onAnswer: (who: Who, status: RsvpStatus | null) => void;
}) {
  const [playerId, setPlayerId] = useState(0);
  const [name, setName] = useState("");
  const [discordId, setDiscordId] = useState("");
  // Loaded when first asked for, so the page doesn't wait on Discord
  const [server, setServer] = useState<ServerPerson[] | null>(null);
  const [, load] = useTransition();
  const isNew = playerId === NEW;
  const fromDiscord = playerId === IN_DISCORD;
  // A name someone on the list has: say so, in case it's them
  const listed = isNew ? players.filter((p) => p.name.toLowerCase() === name.trim().replace(/\s+/g, " ").toLowerCase()) : [];
  const who: Who = isNew ? { name, isNew: listed.length > 0 } : fromDiscord ? { discordId } : { playerId };
  const pick = (id: number) => {
    setPlayerId(id);
    if (id === IN_DISCORD && server === null) load(async () => setServer(await serverPeopleFor(nightId).catch(() => [])));
  };
  const answerFor = (status: RsvpStatus | null) => {
    onAnswer(who, status);
    if (isNew || fromDiscord) {
      setPlayerId(0);
      setName("");
      setDiscordId("");
      // They're on the list now
      setServer(null);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={playerId}
        onChange={(e) => pick(Number(e.target.value))}
        aria-label="Answer for someone else"
        className="w-full rounded-md border border-line bg-table px-2 py-1.5"
      >
        <option value={0}>Answer for someone else…</option>
        <option value={NEW}>Someone new…</option>
        {inDiscord && <option value={IN_DISCORD}>Someone in Discord…</option>}
        {players
          .filter((p) => p.id !== myPlayerId)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.label ?? p.name}
            </option>
          ))}
      </select>
      {isNew && (
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          placeholder="Their name"
          aria-label="Their name"
          className="w-36 rounded-md border border-line bg-table px-2 py-1"
        />
      )}
      {fromDiscord &&
        (server === null ? (
          <span className="text-xs text-slate">Looking in the Discord server…</span>
        ) : server.length === 0 ? (
          <span className="text-xs text-slate">Nobody to add from the Discord server.</span>
        ) : (
          <select
            autoFocus
            value={discordId}
            onChange={(e) => setDiscordId(e.target.value)}
            aria-label="Who in Discord"
            className="max-w-60 rounded-md border border-line bg-table px-2 py-1"
          >
            <option value="">Who?</option>
            {server.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (@{m.username})
              </option>
            ))}
          </select>
        ))}
      {listed.length > 0 && (
        <span className="text-xs text-slate">
          {listed.map((p, i) => (
            <span key={p.id}>
              {i > 0 && " or "}
              <button
                type="button"
                onClick={() => {
                  setPlayerId(p.id);
                  setName("");
                }}
                className="text-accent underline-offset-4 hover:underline"
              >
                {p.label ?? p.name}
              </button>
            </span>
          ))}{" "}
          is on the list already. Answering here adds someone new.
        </span>
      )}
      {(playerId > 0 || (isNew && name.trim()) || (fromDiscord && discordId)) && (
        <>
          {ANSWERS.map((a) => (
            <button key={a.status} type="button" disabled={disabled} onClick={() => answerFor(a.status)} className={buttonClass("secondary", "px-2.5 py-1 text-xs")}>
              {a.label}
            </button>
          ))}
          {playerId > 0 && (
            <button type="button" disabled={disabled} onClick={() => answerFor(null)} className={buttonClass("ghost", "px-2.5 py-1 text-xs")}>
              No answer
            </button>
          )}
        </>
      )}
    </div>
  );
}
