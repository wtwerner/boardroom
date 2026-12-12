"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import clsx from "clsx";
import Link from "next/link";
import { type ActionResult, setAdmin } from "@/app/actions";
import { buttonClass } from "@/components/ui";
import type { GroupSettings } from "@/lib/settings";
import { fillTitle } from "@/lib/night-title";
import { inSentence, titleCase } from "@/lib/text";
import { Field, Group, Input, Select, SettingsForm, Toggle, input, useFormChanged } from "./settings-form";

type Channel = { id: string; name: string; forum: boolean };
type Role = { id: string; name: string };
export type DiscordLists = { channels: Channel[]; roles: Role[]; interactions: boolean };

const short = "max-w-28";

// ---------------------------------------------------------------------------
// General

export function GeneralForm({ settings: s, timeZones, discord, readOnly }: { settings: GroupSettings; timeZones: string[]; discord: boolean; readOnly: boolean }) {
  return (
    <SettingsForm saved={[s.siteName, s.timeZone]} readOnly={readOnly}>
      <Group>
        <Field label="Site name" id="siteName" hint={`Shown in the header, page titles and emails${discord ? ", and on the button under plays posted to Discord" : ""}.`}>
          <Input id="siteName" defaultValue={s.siteName} maxLength={40} autoComplete="off" />
        </Field>
        <TimeZoneField value={s.timeZone} zones={timeZones} />
      </Group>
    </SettingsForm>
  );
}

const noSubscribe = () => () => {};

/** The time zone this browser is in, once it's running here (null on the server) */
function useDeviceTimeZone() {
  return useSyncExternalStore(
    noSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
}

/** "America/Argentina/Buenos_Aires" → "America / Argentina / Buenos Aires", whole so a closed list still says where */
const zoneLabel = (tz: string) => tz.replaceAll("_", " ").replaceAll("/", " / ");

/** Every zone, by region, with the one this device is in offered first when it isn't the group's */
function TimeZoneField({ value, zones }: { value: string; zones: string[] }) {
  const [tz, setTz] = useState(value);
  const device = useDeviceTimeZone();
  const changed = useFormChanged();
  const all = zones.includes(tz) ? zones : [tz, ...zones];
  // By hand rather than Map.groupBy, which older phones don't have
  const regions = new Map<string, string[]>();
  for (const z of all.filter((z) => z.includes("/"))) {
    const region = z.split("/")[0];
    regions.set(region, [...(regions.get(region) ?? []), z]);
  }
  const suggest = device && device !== tz && all.includes(device) ? device : null;
  return (
    <Field
      label="Time zone"
      id="timeZone"
      hint={
        <>
          Used for event times and play dates.
          {suggest && (
            <>
              {" "}
              Your device is set to <strong className="font-medium text-ink">{suggest.replaceAll("_", " ")}</strong>.{" "}
              <button
                type="button"
                onClick={() => {
                  setTz(suggest);
                  changed();
                }}
                className="font-medium text-accent underline-offset-4 hover:underline"
              >
                Use this
              </button>
            </>
          )}
        </>
      }
    >
      <Select id="timeZone" value={tz} onChange={(e) => setTz(e.target.value)}>
        {all
          .filter((z) => !z.includes("/"))
          .map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        {[...regions].map(([region, list]) => (
          <optgroup key={region} label={region}>
            {list.map((z) => (
              <option key={z} value={z}>
                {zoneLabel(z)}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Events

type Names = { core: string; casual: string };
const FALLBACK: Names = { core: "Game night", casual: "Casual night" };

export function EventsForm({
  settings: s,
  sampleDate,
  reminder,
  discord,
  readOnly,
}: {
  settings: GroupSettings;
  /** A date to show new events' titles with (today, where the group is) */
  sampleDate: string;
  /** How reminders go out, and whether anything's calling the site to send them */
  reminder: { how: string; warning: string | null; href: string };
  discord: boolean;
  readOnly: boolean;
}) {
  const saved = [s.coreNightName, s.coreNightTitle, s.coreMinPeople, s.reminderHours, s.nightHours, s.tables, s.trackWins, s.casualNight, s.casualNightName, s.casualNightTitle, s.casualMinPeople];
  return (
    <SettingsForm saved={saved} readOnly={readOnly}>
      <EventsFields settings={s} sampleDate={sampleDate} reminder={reminder} discord={discord} />
    </SettingsForm>
  );
}

function EventsFields({ settings: s, sampleDate, reminder, discord }: { settings: GroupSettings; sampleDate: string; reminder: { how: string; warning: string | null; href: string }; discord: boolean }) {
  const [casual, setCasual] = useState(s.casualNight);
  const [tables, setTables] = useState(s.tables);
  const [wins, setWins] = useState(s.trackWins);
  const [names, setNames] = useState<Names>({ core: s.coreNightName, casual: s.casualNightName });
  return (
    <>
      <Group title="Names and dates">
        <NightFields night="core" names={names} setNames={setNames} title={s.coreNightTitle} minPeople={s.coreMinPeople} sampleDate={sampleDate} />
      </Group>

      <Group title="Reminders and calendars">
        <Field
          label="Reminder (hours before)"
          id="reminderHours"
          hint={
            <>
              How many hours before an event starts to remind people who said Going or Maybe, {reminder.how}. 0 turns reminders off.
              {reminder.warning && (
                <span className="mt-1.5 block rounded-lg bg-meeple-yellow/15 px-2.5 py-1.5 text-ink">
                  {reminder.warning}{" "}
                  <a href={reminder.href} target="_blank" rel="noreferrer" className="font-medium text-accent underline-offset-4 hover:underline">
                    How to set it up
                  </a>
                </span>
              )}
            </>
          }
        >
          <Input id="reminderHours" type="number" inputMode="numeric" min={0} max={72} step={1} defaultValue={s.reminderHours} className={short} />
        </Field>
        <Field label="Event length (hours)" id="nightHours" hint="Sets the end time in people's calendars.">
          <Input id="nightHours" type="number" inputMode="decimal" min={0.5} max={24} step={0.5} defaultValue={s.nightHours} className={short} />
        </Field>
      </Group>

      <Group title="Plays">
        <Toggle name="trackWins" checked={wins} onChange={setWins} label="Track who won">
          Each game logged gets a Who won? button{discord ? " and a line in its Discord post" : ""}, and Stats, games and people&apos;s pages show who wins
          most. Off, nothing about winning shows anywhere.
        </Toggle>
      </Group>

      <Group title="Bigger events">
        <Toggle name="tables" checked={tables} onChange={setTables} label="Tables at events">
          For more people than one game seats, or a day of games: anyone going can add a table to an event, with its own game, start time and seats, and
          everyone picks where to sit.
        </Toggle>
      </Group>

      <Group title="A second night">
        <Toggle name="casualNight" checked={casual} onChange={setCasual} label="A casual night too">
          A lighter night that can include guests, with its own events, plays{discord ? ", channels" : ""} and game picks. People say what they&apos;re bringing instead
          of voting on a game.
        </Toggle>
        {casual && (
          <div className="border-t border-line pt-4">
            <NightFields night="casual" names={names} setNames={setNames} title={s.casualNightTitle} minPeople={s.casualMinPeople} sampleDate={sampleDate} />
          </div>
        )}
      </Group>
    </>
  );
}

function NightFields({
  night,
  names,
  setNames,
  title,
  minPeople,
  sampleDate,
}: {
  night: "core" | "casual";
  names: Names;
  setNames: (n: Names) => void;
  title: string | null;
  minPeople: number;
  sampleDate: string;
}) {
  const nameKey = night === "core" ? "coreNightName" : "casualNightName";
  const titleKey = night === "core" ? "coreNightTitle" : "casualNightTitle";
  const minKey = night === "core" ? "coreMinPeople" : "casualMinPeople";
  const [template, setTemplate] = useState(title ?? "");
  const name = names[night] || FALLBACK[night];
  const used = template.trim() || `{date} ${titleCase(name)}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={night === "core" ? "Event name" : "Casual night name"} id={nameKey} hint={`Used across the site, like “the next ${inSentence(name)}”.`}>
        <Input id={nameKey} defaultValue={names[night]} placeholder={FALLBACK[night]} maxLength={30} autoComplete="off" onChange={(e) => setNames({ ...names, [night]: e.target.value })} />
      </Field>
      <Field
        label="Title for new events"
        id={titleKey}
        hint={
          <>
            Use <code>{"{date}"}</code> for the date and <code>{"{game}"}</code> for the game once it&apos;s locked in. New events will be called{" "}
            <span className="font-medium text-ink">“{fillTitle(used, sampleDate)}”</span>
            {used.includes("{game}") && (
              <>
                , then <span className="font-medium text-ink">“{fillTitle(used, sampleDate, "Cascadia")}”</span>
              </>
            )}
            .
          </>
        }
      >
        <Input id={titleKey} defaultValue={title ?? ""} placeholder={`{date} ${titleCase(name)}`} maxLength={80} autoComplete="off" spellCheck={false} onChange={(e) => setTemplate(e.target.value)} />
      </Field>
      <Field label="Minimum people for a date" id={minKey} hint="When picking a date, dates with fewer people free are marked as too few.">
        <Input id={minKey} type="number" inputMode="numeric" min={1} max={50} step={1} defaultValue={minPeople} className={short} />
      </Field>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Joining

export function JoiningForm({ settings: s, discordSignIn, readOnly }: { settings: GroupSettings; discordSignIn: boolean; readOnly: boolean }) {
  const saved = [s.passwordSignIn, s.groupInvitePeople, s.groupInviteDays, s.casualSignIn];
  return (
    <SettingsForm saved={saved} readOnly={readOnly}>
      <JoiningFields settings={s} discordSignIn={discordSignIn} />
    </SettingsForm>
  );
}

function JoiningFields({ settings: s, discordSignIn }: { settings: GroupSettings; discordSignIn: boolean }) {
  const [passwords, setPasswords] = useState(s.passwordSignIn);
  const [casualSignIn, setCasualSignIn] = useState(s.casualSignIn);
  const invites = passwords || !discordSignIn;
  return (
    <>
      {discordSignIn && (
        <Group title="Signing in">
          {/* Without Discord sign-in it's the only way in, so there's nothing to turn on */}
          <Toggle name="passwordSignIn" checked={passwords} onChange={setPasswords} label="People can join without Discord">
            Admins can invite people who aren&apos;t on Discord with a link from People and access. They sign in with email and a password. Turning this off keeps
            their accounts but stops them signing in.
          </Toggle>
          {s.casualNight && (
            <div className="border-t border-line pt-4">
              <Toggle name="casualSignIn" checked={casualSignIn} onChange={setCasualSignIn} label={`${s.casualNightName} players can sign in`}>
                Anyone in the Discord server without the member role can sign in with an account for the {inSentence(s.casualNightName)} only: their own ratings,
                rankings and collection, plus its events and plays. They don&apos;t see the {inSentence(s.coreNightName)}. Change someone&apos;s access on People and access.
              </Toggle>
            </div>
          )}
        </Group>
      )}
      {invites && (
        <Group title="Group invite links" intro="Limits for links shared in a group chat. A link for one person always works once.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Most people per link" id="groupInvitePeople" hint="Also applies to links already shared.">
              <Input id="groupInvitePeople" type="number" inputMode="numeric" min={1} max={500} step={1} defaultValue={s.groupInvitePeople} className={short} />
            </Field>
            <Field label="Days before a link expires" id="groupInviteDays" hint="Applies to new links. You can turn a link off sooner on People and access.">
              <Input id="groupInviteDays" type="number" inputMode="numeric" min={1} max={90} step={1} defaultValue={s.groupInviteDays} className={short} />
            </Field>
          </div>
        </Group>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Rankings

/** A game the group has, and its BGG weight (null until BGG has one), to show where the line falls */
export type Weighed = { id: number; name: string; weight: number | null };

/** What the two ranking lists are called (TIER_LABEL, which the client can't import) */
type Lists = { heavy: string; light: string };

export function RankingsForm({ settings: s, games, lists, readOnly }: { settings: GroupSettings; games: Weighed[]; lists: Lists; readOnly: boolean }) {
  return (
    <SettingsForm saved={[s.heavyWeight, s.showBggRatings, s.guessShown]} readOnly={readOnly}>
      <RankingsFields settings={s} games={games} lists={lists} />
    </SettingsForm>
  );
}

function RankingsFields({ settings: s, games, lists }: { settings: GroupSettings; games: Weighed[]; lists: Lists }) {
  const [weight, setWeight] = useState(String(s.heavyWeight));
  const [showBgg, setShowBgg] = useState(s.showBggRatings);
  const line = Number(weight);
  const valid = weight !== "" && Number.isFinite(line);
  // As gameTier has it: a game BGG hasn't weighed is ranked with the light ones
  const weighed = games.filter((g): g is Weighed & { weight: number } => g.weight !== null);
  const heavy = valid ? weighed.filter((g) => g.weight >= line) : [];
  const light = valid ? weighed.filter((g) => g.weight < line) : [];
  const unweighed = games.length - weighed.length;
  // The games either side of the line: the lightest heavy one and the heaviest light one
  const lightestHeavy = heavy.reduce<Weighed | null>((a, g) => (!a || g.weight < a.weight! ? g : a), null);
  const heaviestLight = light.reduce<Weighed | null>((a, g) => (!a || g.weight > a.weight! ? g : a), null);
  return (
    <>
      <Group title={`${lists.heavy} and ${inSentence(lists.light)}`} intro="Games are ranked in two lists, so a party game never has to beat a long strategy game.">
        <Field
          label={`${lists.heavy} start at BGG weight`}
          id="heavyWeight"
          hint={`BGG weight runs from 1 (lightest) to 5 (heaviest). Games at this weight or above are ranked with the ${inSentence(lists.heavy)}, the rest with the ${inSentence(lists.light)}. Anyone can move a game to the other list from its page.`}
        >
          <Input id="heavyWeight" type="number" inputMode="decimal" min={1} max={5} step={0.05} defaultValue={s.heavyWeight} onChange={(e) => setWeight(e.target.value)} className={short} />
        </Field>
        {games.length > 0 && valid && (
          <div className="rounded-lg bg-table px-3 py-2.5 text-sm" aria-live="polite">
            <p>
              At this weight, <strong className="tabular font-semibold">{heavy.length}</strong> of the group&apos;s games go with the {inSentence(lists.heavy)} and{" "}
              <strong className="tabular font-semibold">{light.length + unweighed}</strong> with the {inSentence(lists.light)}
              {unweighed > 0 && <span className="text-slate"> (including {unweighed} BGG hasn&apos;t weighed yet)</span>}.
            </p>
            {(lightestHeavy || heaviestLight) && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-slate">
                {lightestHeavy && (
                  <li>
                    Lightest of the {inSentence(lists.heavy)}: <Link href={`/games/${lightestHeavy.id}`} className="text-ink hover:underline">{lightestHeavy.name}</Link> <span className="tabular">({lightestHeavy.weight!.toFixed(2)})</span>
                  </li>
                )}
                {heaviestLight && (
                  <li>
                    Heaviest of the {inSentence(lists.light)}: <Link href={`/games/${heaviestLight.id}`} className="text-ink hover:underline">{heaviestLight.name}</Link> <span className="tabular">({heaviestLight.weight!.toFixed(2)})</span>
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
      </Group>
      <Group title="BGG ratings">
        <Toggle name="showBggRatings" checked={showBgg} onChange={setShowBgg} label="Show people's BGG ratings">
          Shows each person&apos;s BGG rating next to their face on a game&apos;s page, and on the shelf when you point at a face. BGG ratings are used either way: they
          suggest how you&apos;d rate a game, settle easy calls when ranking, and fill in for missing ratings in the planner.
        </Toggle>
      </Group>
      <Group title="Guesses" intro="How Discover, a game's page and the planner show what someone would likely think of a game they haven't rated.">
        <Field
          label="Show each guess as"
          id="guessShown"
          hint="Most of what people rate they like, so their average game is a good one: beating it half the time is a fine bet, not a coin flip. The faces read the same guess as the odds of each face, 😍 🙂 😐 🙁, from how often each person gives each. It's the same guess either way; lists go by the number they show, so their order can shift a little."
        >
          <Select id="guessShown" defaultValue={s.guessShown} className="w-auto">
            <option value="average">The chance it beats their average game</option>
            <option value="faces">The chance they&apos;d love it, with the odds of each face</option>
          </Select>
        </Field>
      </Group>
    </>
  );
}

// ---------------------------------------------------------------------------
// Discord

export function DiscordForm({ settings: s, discord, readOnly }: { settings: GroupSettings; discord: DiscordLists; readOnly: boolean }) {
  const keys = ["memberRole", "welcomeChannel", "playsChannel", "coreEventsChannel", "coreAnnounceChannel", "coreNightPing", "casualChannel", "casualEventsChannel", "casualAnnounceChannel", "casualNightPing"] as const;
  return (
    <SettingsForm saved={keys.map((k) => s[k])} readOnly={readOnly}>
      <Group title="Who's in the group">
        <Field
          label="Member role"
          id="memberRole"
          hint="People with this role become members the first time they sign in. After that, People and access decides, and the bot adds or removes the role to match. With no role, anyone in the server signs in as a member."
        >
          <RolePicker id="memberRole" value={s.memberRole} roles={discord.roles} none="None: anyone in the server" />
        </Field>
        <Field
          label="Welcome channel"
          id="welcomeChannel"
          hint="Where people invited to the group are welcomed. If empty, the announcements channel is used, then the events channel, then the plays channel."
        >
          <ChannelPicker id="welcomeChannel" value={s.welcomeChannel} channels={discord.channels} none="The usual place" />
        </Field>
      </Group>
      <DiscordNight night="core" title={s.casualNight ? s.coreNightName : "Channels"} settings={s} discord={discord} />
      {s.casualNight && <DiscordNight night="casual" title={s.casualNightName} settings={s} discord={discord} />}
    </SettingsForm>
  );
}

function DiscordNight({ night, title, settings: s, discord }: { night: "core" | "casual"; title: string; settings: GroupSettings; discord: DiscordLists }) {
  const keys =
    night === "core"
      ? ({ plays: "playsChannel", events: "coreEventsChannel", announce: "coreAnnounceChannel", ping: "coreNightPing" } as const)
      : ({ plays: "casualChannel", events: "casualEventsChannel", announce: "casualAnnounceChannel", ping: "casualNightPing" } as const);
  return (
    <Group title={title}>
      <Field label="Plays channel" id={keys.plays} hint="Plays logged on the site are posted here, and plays people write here are imported.">
        <ChannelPicker id={keys.plays} value={s[keys.plays]} channels={discord.channels} none="None" />
      </Field>
      <Field
        label="Events channel"
        id={keys.events}
        hint={discord.interactions ? "Each event is posted here with a thread and buttons to answer. A text channel or a forum." : "Posting events needs DISCORD_PUBLIC_KEY set, so people can answer with the buttons."}
      >
        <ChannelPicker id={keys.events} value={s[keys.events]} channels={discord.channels} none="None" />
      </Field>
      <Field label="Announcements channel" id={keys.announce} hint="Optional. Use it when the events channel isn't one people chat in, like a forum. Each event is also announced here, with a link to its post.">
        <ChannelPicker id={keys.announce} value={s[keys.announce]} channels={discord.channels} none="None" />
      </Field>
      <Field
        label="Ping when an event is posted"
        id={keys.ping}
        hint="Only the first post pings, not edits. An event still picking a date pings once the date is set. @here, @everyone and roles that can't normally be mentioned need the bot to have Mention All Roles."
      >
        <RolePicker id={keys.ping} value={s[keys.ping]} roles={discord.roles} none="Nobody" extra={[["here", "@here"], ["everyone", "@everyone"]]} />
      </Field>
    </Group>
  );
}

/** A channel from the server, or a pasted id when the bot can't list them */
function ChannelPicker({ id, value, channels, none }: { id: string; value: string | null; channels: Channel[]; none: string }) {
  if (!channels.length) return <Input id={id} defaultValue={value ?? ""} placeholder="Channel id…" inputMode="numeric" autoComplete="off" spellCheck={false} />;
  return (
    <Select id={id} defaultValue={value ?? ""}>
      <option value="">{none}</option>
      {/* Keep a channel that's gone (or the bot can't see) selectable, so saving doesn't quietly clear it */}
      {value && !channels.some((c) => c.id === value) && <option value={value}>Unknown channel ({value})</option>}
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          #{c.name}
          {c.forum ? " (forum)" : ""}
        </option>
      ))}
    </Select>
  );
}

function RolePicker({ id, value, roles, none, extra = [] }: { id: string; value: string | null; roles: Role[]; none: string; extra?: [string, string][] }) {
  if (!roles.length && !extra.length) return <Input id={id} defaultValue={value ?? ""} placeholder="Role id…" inputMode="numeric" autoComplete="off" spellCheck={false} />;
  const known = extra.some(([v]) => v === value) || roles.some((r) => r.id === value);
  return (
    <Select id={id} defaultValue={value ?? ""}>
      <option value="">{none}</option>
      {value && !known && <option value={value}>Unknown role ({value})</option>}
      {extra.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
      {roles.map((r) => (
        <option key={r.id} value={r.id}>
          @{r.name}
        </option>
      ))}
    </Select>
  );
}

// ---------------------------------------------------------------------------
// Admins

export function AdminList({ members, meId, readOnly }: { members: { id: string; name: string; isAdmin: boolean }[]; meId: string; readOnly: boolean }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pick, setPick] = useState("");
  const admins = members.filter((m) => m.isAdmin);
  const others = members.filter((m) => !m.isAdmin);
  const change = (userId: string, admin: boolean) =>
    start(async () => {
      setResult(await setAdmin(userId, admin));
      setPick("");
    });

  return (
    <div className="space-y-4">
      {admins.length > 0 && (
        <ul className="divide-y divide-line">
          {admins.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                {a.name}
                {a.id === meId && <span className="text-xs text-slate"> (you)</span>}
              </span>
              {admins.length > 1 && !readOnly && (
                <button type="button" disabled={pending} onClick={() => change(a.id, false)} className={buttonClass("ghost", "text-xs")}>
                  {a.id === meId ? "Step down" : "Remove"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && !readOnly && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Member to make an admin" value={pick} onChange={(e) => setPick(e.target.value)} className={clsx(input, "w-auto min-w-40 flex-1")}>
            <option value="">Choose a member</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === meId ? `${m.name} (you)` : m.name}
              </option>
            ))}
          </select>
          <button type="button" disabled={pending || !pick} onClick={() => change(pick, true)} className={buttonClass("secondary")}>
            Make admin
          </button>
        </div>
      )}
      {others.length === 0 && admins.length > 0 && !readOnly && <p className="text-sm text-slate">Once someone else joins, you can make them an admin here too.</p>}
      {result && (
        <p role="status" className={clsx("text-sm", result.ok ? "text-slate" : "text-meeple-red")}>
          {result.ok ? result.message : result.error}
        </p>
      )}
    </div>
  );
}
