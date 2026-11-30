"use client";

import { useActionState, useState, useTransition } from "react";
import clsx from "clsx";
import { type ActionResult, type MailServerResult, removeMailServer, saveMailServerSettings } from "@/app/actions";
import { Panel, Section, buttonClass } from "@/components/ui";
import type { MailServerForm } from "@/lib/mail-server";
import { Field } from "./settings-form";

const input = "w-full rounded-lg border border-line bg-table px-3 py-2 text-sm";

/** Services people are likely to have, to fill in what's the same for everyone */
const PRESETS = [
  { name: "Resend", host: "smtp.resend.com", port: 465, user: "resend" },
  { name: "Gmail", host: "smtp.gmail.com", port: 465, user: "" },
] as const;

/**
 * Group settings' mail server. Its own form, so the password only goes to the server when it's
 * typed, and saving tries it before anything's kept.
 */
export function MailServerSettings({
  saved,
  sending,
  siteName,
  discord,
  readOnly,
}: {
  saved: MailServerForm | null;
  /** What the site's sending through right now (EMAIL), if anything */
  sending: "site" | "env" | null;
  siteName: string;
  discord: boolean;
  readOnly: boolean;
}) {
  const [state, action, pending] = useActionState<MailServerResult | null, FormData>(saveMailServerSettings, null);
  const [removing, startRemove] = useTransition();
  const [removed, setRemoved] = useState<ActionResult | null>(null);
  // Kept as typed, since React clears a form's own fields after it's sent, and a test that fails shouldn't lose them
  const [server, setServer] = useState({
    host: saved?.host ?? "",
    port: String(saved?.port ?? 465),
    user: saved?.user ?? "",
    fromAddress: saved?.fromAddress ?? "",
    fromName: saved?.fromName ?? "",
  });
  const errors = state && !state.ok && "fields" in state ? state.fields : {};
  const result = removed ?? state;

  const status = saved
    ? saved.broken
      ? "Email is off. The saved password can't be read since the site's secret changed. Enter it again below to turn email back on."
      : sending === "site"
        ? `Email is on. It's sent from ${saved.fromName ?? siteName} <${saved.fromAddress}> through ${saved.host}.`
        : "Email is off. The site needs its address (BETTER_AUTH_URL) to put links in emails."
    : sending === "env"
      ? "Email is on, through SMTP_URL in the site's environment. A server saved here replaces it."
      : "Email is off. Add a mail server so the site can send reminders, event updates and password resets.";

  return (
    <Section id="email" title="Email" className="scroll-mt-6">
      <p className="mb-3 text-sm text-slate">
        {status}
        {discord && " Emails go to people Discord doesn't reach, and to anyone who asks for them on Settings."}
      </p>
      <Panel className="space-y-4 p-4">
        <form action={action} onSubmit={() => setRemoved(null)} className="space-y-4">
          <fieldset disabled={readOnly || pending} className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate">
              <span>Fill in settings for</span>
              {PRESETS.map((p) => (
                <button key={p.name} type="button" onClick={() => setServer({ ...server, host: p.host, port: String(p.port), user: p.user || server.user })} className={buttonClass("ghost", "text-xs")}>
                  {p.name}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
              <Field label="Server" id="host" error={errors.host}>
                <input id="host" name="host" value={server.host} onChange={(e) => setServer({ ...server, host: e.target.value })} placeholder="smtp.example.com" autoComplete="off" spellCheck={false} className={input} />
              </Field>
              <Field label="Port" id="port" error={errors.port}>
                <input id="port" name="port" type="number" min={1} max={65535} value={server.port} onChange={(e) => setServer({ ...server, port: e.target.value })} className={input} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Username" id="user" error={errors.user}>
                <input id="user" name="user" value={server.user} onChange={(e) => setServer({ ...server, user: e.target.value })} autoComplete="off" spellCheck={false} className={input} />
              </Field>
              <Field label="Password" id="pass" hint={saved && !saved.broken ? "Saved. Leave it blank to keep it." : undefined} error={errors.pass}>
                <input id="pass" name="pass" type="password" placeholder={saved && !saved.broken ? "••••••••" : ""} autoComplete="new-password" className={input} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From address" id="fromAddress" hint="An address your mail service lets you send from." error={errors.fromAddress}>
                <input id="fromAddress" name="fromAddress" type="email" value={server.fromAddress} onChange={(e) => setServer({ ...server, fromAddress: e.target.value })} placeholder="games@example.com" className={input} />
              </Field>
              <Field label="From name" id="fromName" hint="Leave blank to use the site name." error={errors.fromName}>
                <input id="fromName" name="fromName" value={server.fromName} onChange={(e) => setServer({ ...server, fromName: e.target.value })} placeholder={siteName} maxLength={60} className={input} />
              </Field>
            </div>
          </fieldset>

          <details className="text-sm text-slate">
            <summary className="cursor-pointer">Which mail service?</summary>
            <div className="mt-2 space-y-2">
              <p>
                Any service with SMTP works. Resend&apos;s free plan is enough for a group: verify a domain you own, create an API key, and use it as the
                password. The From address must be on that domain.
              </p>
              <p>
                No domain? Use Gmail: your address as the username and From address, and an app password (Google account → Security → App passwords), not
                your normal password.
              </p>
            </div>
          </details>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <button className={buttonClass("primary")} disabled={pending || removing}>{pending ? "Trying it…" : "Save and send a test"}</button>
              {saved && (
                <button
                  type="button"
                  disabled={pending || removing}
                  onClick={() => startRemove(async () => setRemoved(await removeMailServer()))}
                  className={buttonClass("ghost")}
                >
                  {removing ? "Removing…" : "Remove"}
                </button>
              )}
              {result ? (
                <p role="status" className={clsx("text-sm", result.ok ? "text-slate" : "text-meeple-red")}>
                  {result.ok ? result.message : result.error}
                </p>
              ) : (
                <p className="text-sm text-slate">Saving connects to the server and sends you a test email first. If that fails, nothing is saved.</p>
              )}
            </div>
          )}
        </form>
      </Panel>
    </Section>
  );
}
