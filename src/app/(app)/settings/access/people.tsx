import clsx from "clsx";
import { Check, Minus } from "lucide-react";
import { CASUAL_NIGHT, CASUAL_SIGN_IN, DEMO, DISCORD_BOT, DISCORD_SIGN_IN, GROUP_INVITE, NIGHT_NAMES, PASSWORD_SIGN_IN, TIME_ZONE, TRACK_WINS } from "@/config";
import type { Access } from "@/db/enums";
import { Avatar, DemoNote, Empty, Meeple, Panel, Section, formatDate } from "@/components/ui";
import { type Allowed, capabilities, roleMismatch, signInAccess } from "@/lib/access";
import { hasMemberRole, listGuildMembers } from "@/lib/discord";
import { openInvites } from "@/lib/account-store";
import { type AccessOverview, getAccessOverview, getPlayers } from "@/lib/queries";
import { canManageGroup, requireUser } from "@/lib/session";
import { inSentence } from "@/lib/text";
import { AccessControls, MatchDiscordButton } from "./access-controls";
import { CloseInvite, InviteForm } from "./invites";

type Account = AccessOverview["accounts"][number];
/** Whether they hold Discord's member role, or null when the group has no role or Discord couldn't say */
type RoleState = { inServer: boolean; hasRole: boolean | null };

/**
 * For admins only: who's a member, who has a casual account and who's off the site, what each can
 * do, and where Discord's member role disagrees. Anyone else gets nothing.
 */
export async function PeopleAndAccess() {
  const me = await requireUser();
  if (me.access !== "member" || !(await canManageGroup())) return null;
  const [{ accounts, regulars, withoutAccount }, server, invites, players] = await Promise.all([
    getAccessOverview(),
    listGuildMembers(),
    PASSWORD_SIGN_IN ? openInvites() : [],
    PASSWORD_SIGN_IN ? getPlayers() : [],
  ]);
  // Discord's view, when the bot can read the server: who's in it and who holds the role
  const discord = new Map(server.map((m) => [m.id, m]));
  const roleOf = (discordId: string | null): RoleState | null => {
    if (!discordId || server.length === 0) return null;
    const m = discord.get(discordId);
    return { inServer: Boolean(m), hasRole: m ? m.hasRole : null };
  };
  const readOnly = DEMO;
  const casualName = NIGHT_NAMES.casual;
  const names = { core: inSentence(NIGHT_NAMES.core), casual: inSentence(NIGHT_NAMES.casual) };
  // Without a casual night there's no casual side to the site: nobody's moved there, and anyone already there can't sign in
  const showCasual = CASUAL_NIGHT || accounts.some((a) => a.access === "casual");
  const rows = capabilities(names, { discord: DISCORD_BOT, wins: TRACK_WINS });
  const byAccess = (a: Access) => accounts.filter((x) => x.access === a);
  const members = byAccess("member").sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.name.localeCompare(b.name));
  const casual = byAccess("casual");
  const removed = byAccess("removed");
  // Everyone in the Discord server who hasn't signed in, with what they'd get if they did and the nights the play logs have them at
  const listServer = DISCORD_SIGN_IN && server.length > 0;
  const signedIn = new Set(accounts.map((a) => a.discordId).filter(Boolean));
  const nightsOf = new Map(withoutAccount.flatMap((p) => (p.discordId ? [[p.discordId, p] as const] : [])));
  const notSignedIn = listServer
    ? server
        .filter((m) => !signedIn.has(m.id))
        .map((m) => {
          const nights = nightsOf.get(m.id);
          const gets = signInAccess({ inServer: true, hasRole: m.hasRole, existing: null, casualSignIn: CASUAL_SIGN_IN, casualNight: CASUAL_NIGHT });
          return { ...m, color: nights?.color ?? null, nights, gets: gets.ok ? gets.access : null };
        })
        .sort((a, b) => (b.nights ? b.nights.core + b.nights.casual : 0) - (a.nights ? a.nights.core + a.nights.casual : 0) || a.name.localeCompare(b.name))
    : [];
  // With the server listed, the regulars left are the ones who aren't in it, or whose plays aren't linked to their Discord
  const regularsLeft = listServer ? regulars.filter((r) => !r.discordId || !discord.has(r.discordId)) : regulars;
  const mismatched = accounts.filter((a) => {
    const r = roleOf(a.discordId);
    return r?.inServer && roleMismatch(a.access, r.hasRole);
  });

  const row = (a: Account) => (
    <PersonRow key={a.id} a={a} role={roleOf(a.discordId)} isMe={a.id === me.id} names={names} casualName={casualName} readOnly={readOnly} />
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <p className="-mt-1 text-sm text-slate">
          Choose who&apos;s a member{showCasual && `, who has a ${names.casual} account`} and who&apos;s off the site. Only admins see this.
          {hasMemberRole() && " Discord's member role follows what you choose here."}
        </p>
        {readOnly && <DemoNote className="rounded-lg px-3 py-2">On the demo you can look, but changes are off.</DemoNote>}
      </div>

      <dl className={clsx("grid gap-px overflow-hidden rounded-xl border border-line bg-line", showCasual ? "grid-cols-3" : "grid-cols-2")}>
        <Tile label="Members" value={members.length} note={`${members.filter((m) => m.isAdmin).length} admin${members.filter((m) => m.isAdmin).length === 1 ? "" : "s"}`} />
        {showCasual && <Tile label={`${casualName} accounts`} value={casual.length} note={signInNote()} />}
        <Tile label="Off the site" value={removed.length} note="can't sign in" />
      </dl>

      {PASSWORD_SIGN_IN && (
        <Section level={4} id="invite" title="Invite people" className="scroll-mt-20 lg:scroll-mt-6">
          <p className="mb-3 max-w-2xl text-sm text-slate">
            {DISCORD_SIGN_IN ? "For people who aren't in Discord: " : ""}
            {DISCORD_SIGN_IN ? "make" : "Make"} a link and share it wherever the group talks. Whoever opens it creates an account with email and a password.
          </p>
          <Panel>
            <InviteForm players={players.filter((p) => !p.userId).map((p) => ({ id: p.id, name: p.label }))} casual={CASUAL_NIGHT ? casualName : null} limit={GROUP_INVITE} />
            {invites.length > 0 && (
              <ul className="divide-y divide-line border-t border-line" aria-label="Invites that still work">
                {invites.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{v.label ?? v.player ?? (v.once ? "One person" : "The group's chat")}</span>
                      <span className="block text-xs text-slate">
                        {[
                          v.access === "casual" ? `${casualName} only` : "Member",
                          v.label && v.player && `as ${v.player}`,
                          !v.once && `${v.uses} of ${GROUP_INVITE.people} joined`,
                          v.by && `made by ${v.by}`,
                          `until ${v.expiresAt.toLocaleDateString("en-US", { timeZone: TIME_ZONE, month: "short", day: "numeric" })}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <CloseInvite id={v.id} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </Section>
      )}

      {mismatched.length > 0 && (
        <Section level={4} title="Discord doesn't match">
          <p className="mb-3 max-w-2xl text-sm text-slate">
            Someone changed the member role in Discord by hand, or the bot couldn&apos;t. Boardroom goes by what&apos;s here: match Discord to it, or
            change them below.
          </p>
          <Panel className="divide-y divide-line border-meeple-yellow/70">
            {mismatched.map((a) => {
              const extra = roleMismatch(a.access, roleOf(a.discordId)?.hasRole ?? null) === "extra-role";
              return (
                <div key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                  <Avatar src={a.image} name={a.name} color={a.color} className="size-7" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{a.name}</span>
                    <span className="block text-xs text-slate">
                      {extra
                        ? `${a.access === "removed" ? "Off the site" : `${casualName} only here`}, but has the member role in Discord, so sees the ${names.core}'s channels`
                        : "A member here, but doesn't have the member role in Discord"}
                    </span>
                  </span>
                  <MatchDiscordButton userId={a.id} readOnly={readOnly} />
                </div>
              );
            })}
          </Panel>
        </Section>
      )}

      <Section level={4} title={`Members (${members.length})`}>
        <Panel className="divide-y divide-line">{members.map(row)}</Panel>
      </Section>

      {showCasual && (
        <Section level={4} title={`${casualName} accounts (${casual.length})`}>
          {!CASUAL_NIGHT && (
            <p className="mb-3 max-w-2xl text-sm text-slate">
              &quot;A casual night too&quot; is off on Group settings → Events, so they can&apos;t sign in. Everything of theirs is kept: make them a member, take
              them off the site, or turn it back on.
            </p>
          )}
          {casual.length ? (
            <Panel className="divide-y divide-line">{casual.map(row)}</Panel>
          ) : (
            <Empty>
              {CASUAL_SIGN_IN && DISCORD_SIGN_IN
                ? "None yet. Anyone in the Discord server without the member role gets one when they sign in."
                : PASSWORD_SIGN_IN
                  ? `None yet. Invite someone to the ${names.casual} only to make one.`
                  : `None yet. Turn on "${NIGHT_NAMES.casual} players can sign in" on Group settings → Joining to allow them.`}
            </Empty>
          )}
        </Section>
      )}

      {removed.length > 0 && (
        <Section level={4} title={`Off the site (${removed.length})`}>
          <Panel className="divide-y divide-line">{removed.map(row)}</Panel>
        </Section>
      )}

      {notSignedIn.length > 0 && (
        <Section level={4} title={`In Discord, not signed in yet (${notSignedIn.length})`}>
          <p className="mb-3 max-w-2xl text-sm text-slate">{notSignedInNote(notSignedIn.some((m) => !m.gets), names.core, casualName)}</p>
          <Panel className="divide-y divide-line">
            {notSignedIn.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                <Meeple color={m.color} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{m.name}</span>
                  <span className="block text-xs text-slate">{nightsLine(m.nights, names)}</span>
                </span>
                <Chip tone={m.gets ? "ok" : "muted"}>{m.gets === "member" ? "Member" : m.gets === "casual" ? casualName : "Can't sign in"}</Chip>
              </div>
            ))}
          </Panel>
        </Section>
      )}

      {CASUAL_NIGHT && regularsLeft.length > 0 && (
        <Section level={4} title={listServer ? `${NIGHT_NAMES.casual} regulars not in Discord` : `${NIGHT_NAMES.casual} regulars without an account`}>
          <p className="mb-3 max-w-2xl text-sm text-slate">
            Came twice or more in the last year.{" "}
            {PASSWORD_SIGN_IN
              ? "Invite one above, choosing their name in past plays, and those plays are theirs."
              : listServer
                ? "They need an invite to the Discord server before they can sign in. Discord not linked means their plays don't say who they are in Discord, so they might be in it under another name."
                : CASUAL_SIGN_IN
                  ? "Anyone here who's in the Discord server can sign in with Discord now, and their plays come with them. The rest need an invite to the server first."
                  : `They could sign in once "${casualName} players can sign in" is on and they're in the Discord server.`}
          </p>
          <Panel className="divide-y divide-line">
            {regularsLeft.map((r) => {
              // Only Discord can say whether someone's in the server; a player with no Discord linked might be anyway
              const where = !DISCORD_BOT ? null : !r.discordId ? "Discord not linked" : !server.length ? null : discord.has(r.discordId) ? "In Discord" : "Not in Discord";
              return (
                <div key={r.playerId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                  <Meeple color={r.color} />
                  <span className="min-w-0 flex-1 font-medium">{r.name}</span>
                  <span className="tabular text-xs text-slate">
                    {r.casual} {r.casual === 1 ? "night" : "nights"}
                    {r.last && `, last ${formatDate(r.last, { month: "short", day: "numeric" })}`}
                  </span>
                  {where && <Chip tone={where === "In Discord" ? "ok" : "muted"}>{where}</Chip>}
                </div>
              );
            })}
          </Panel>
        </Section>
      )}

      <details>
        <summary className="cursor-pointer text-base font-semibold">What each can do</summary>
        <p className="mt-2 mb-3 max-w-2xl text-sm text-slate">
          {showCasual
            ? `${casualName} accounts see everything except the ${names.core}'s events, plays and group list, which are hidden from them rather than shown as locked. Only members run events and look after the group's records.`
            : "Members can do everything with the group's plays, events and games. Admins can also change Group settings and who's on the site."}
        </p>
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-slate">
                <th className="py-2 pr-2 pl-3 font-medium">Can…</th>
                <th className="w-24 px-2 py-2 text-center font-medium">Admins</th>
                <th className="w-24 px-2 py-2 text-center font-medium">Members</th>
                {showCasual && <th className="w-28 px-2 py-2 text-center font-medium">{casualName}</th>}
              </tr>
            </thead>
            {[...new Set(rows.map((c) => c.area))].map((area) => (
              <tbody key={area} className="border-b border-line last:border-0">
                <tr>
                  <th colSpan={showCasual ? 4 : 3} className="bg-table/60 px-3 pt-2.5 pb-1 text-left text-[0.7rem] font-semibold tracking-wider text-slate uppercase">
                    {area}
                  </th>
                </tr>
                {rows.filter((c) => c.area === area && (showCasual || !c.aboutCasual)).map((c) => (
                  <tr key={c.what}>
                    <td className="py-1.5 pr-2 pl-3">{c.what}</td>
                    <td className="px-2 py-1.5 text-center">
                      <Cell allowed={c.admin} casualName={casualName} />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Cell allowed={c.member} casualName={casualName} />
                    </td>
                    {showCasual && (
                      <td className="px-2 py-1.5 text-center">
                        <Cell allowed={c.casual} casualName={casualName} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </Panel>
      </details>
    </div>
  );
}

/** What signing in does for the people in the Discord server who haven't yet */
function notSignedInNote(someCant: boolean, core: string, casualName: string) {
  const link = "Post a link to the site where they'll see it, and anyone in past plays gets those plays when they sign in.";
  if (!someCant) return `They can sign in with Discord now, as what it says beside them. ${link}`;
  if (!CASUAL_NIGHT) return `Those with the member role can sign in now. Everyone else can't, since the group has only the ${core}. ${link}`;
  return `Those with the member role can sign in now. Everyone else can once "${casualName} players can sign in" is on, on Group settings → Joining. ${link}`;
}

/** The nights the play logs have someone at in the last year, for a row about them */
function nightsLine(n: { core: number; casual: number; last: string | null } | undefined, names: { core: string; casual: string }) {
  if (!n || (!n.core && !n.casual)) return "Not in any plays from the last year";
  // The same words as an account's row: a night's name, plural by count
  const part = (count: number, name: string) => count > 0 && `${count} ${name}${count === 1 ? "" : "s"}`;
  const parts = [part(n.casual, names.casual), part(n.core, CASUAL_NIGHT ? names.core : "event")].filter(Boolean).join(", ");
  return n.last ? `${parts}, last ${formatDate(n.last, { month: "short", day: "numeric" })}` : parts;
}

/** How new people get a casual account, for the tile under the count */
function signInNote() {
  if (!CASUAL_NIGHT) return "can't sign in";
  return PASSWORD_SIGN_IN && !DISCORD_SIGN_IN ? "by invite" : CASUAL_SIGN_IN ? "sign-in on" : "sign-in off";
}

function Tile({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-xs text-slate">{label}</dt>
      <dd className="font-display tabular mt-0.5 text-3xl">{value}</dd>
      <dd className="text-xs text-slate">{note}</dd>
    </div>
  );
}

function PersonRow({
  a,
  role,
  isMe,
  names,
  casualName,
  readOnly,
}: {
  a: Account;
  role: RoleState | null;
  isMe: boolean;
  names: { core: string; casual: string };
  casualName: string;
  readOnly: boolean;
}) {
  const nights = [
    a.coreNights > 0 && `${a.coreNights} ${CASUAL_NIGHT ? names.core : "event"}${a.coreNights === 1 ? "" : "s"}`,
    a.casualNights > 0 && `${a.casualNights} ${names.casual}${a.casualNights === 1 ? "" : "s"}`,
  ].filter(Boolean);
  const facts = [
    nights.length ? `${nights.join(", ")} in the last year` : "no events in the last year",
    a.rated > 0 && `${a.rated} rated`,
    a.lastSeen ? `on the site ${formatDate(new Date(a.lastSeen).toISOString().slice(0, 10), { month: "short", day: "numeric" })}` : null,
  ].filter(Boolean);
  const mismatch = role?.inServer ? roleMismatch(a.access, role.hasRole) : null;
  return (
    <div className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar src={a.image} name={a.name} color={a.color} className={clsx("size-8 shrink-0", a.access === "removed" && "opacity-50")} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{a.name}</span>
            {isMe && <span className="text-xs text-slate">(you)</span>}
            {a.isAdmin && <Chip tone="ok">Admin</Chip>}
            {role && !role.inServer && <Chip tone="warn">Left Discord</Chip>}
            {role?.inServer && role.hasRole !== null && (
              <Chip tone={mismatch ? "warn" : "muted"}>{role.hasRole ? "Has the role" : "No role"}</Chip>
            )}
          </span>
          <span className="block text-xs text-slate">{facts.join(" · ")}</span>
        </span>
      </div>
      <AccessControls
        userId={a.id}
        name={a.name}
        access={a.access}
        isAdmin={a.isAdmin}
        isMe={isMe}
        names={names}
        casualName={casualName}
        offerCasual={CASUAL_NIGHT}
        readOnly={readOnly}
        passwords={PASSWORD_SIGN_IN}
      />
    </div>
  );
}

function Chip({ tone, children }: { tone: "ok" | "warn" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        "rounded-full px-1.5 py-px text-[0.65rem] font-medium whitespace-nowrap",
        tone === "ok" && "bg-felt/15 text-ink",
        tone === "warn" && "bg-meeple-yellow/25 text-ink",
        tone === "muted" && "bg-table text-slate",
      )}
    >
      {children}
    </span>
  );
}

function Cell({ allowed, casualName }: { allowed: Allowed; casualName: string }) {
  if (allowed === "yes") return <Check className="mx-auto size-4 text-felt" strokeWidth={3} aria-label="Yes" />;
  if (allowed === "no") return <Minus className="mx-auto size-4 text-slate/50" aria-label="No" />;
  return (
    <span className="rounded-full bg-night-casual/20 px-1.5 py-px text-[0.7rem] font-medium whitespace-nowrap">
      {allowed === "own" ? "Their own" : casualName}
    </span>
  );
}
