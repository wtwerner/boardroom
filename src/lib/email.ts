import "server-only";
import { createTransport } from "nodemailer";
import { EMAIL } from "@/config";
import type { Email } from "./email-message";
import type { Mail } from "./mail-server";

/** Whether the site can email people: a mail server on Group settings, or SMTP_URL and EMAIL_FROM */
export const emailReady = () => EMAIL !== null;

type Transport = ReturnType<typeof createTransport>;

/** A server that doesn't answer gives up in seconds, not nodemailer's minutes, so saving or a cron isn't left waiting */
const TIMEOUTS = { connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 };

const connect = (mail: Mail) => createTransport(typeof mail.transport === "string" ? { url: mail.transport, ...TIMEOUTS } : { ...mail.transport, ...TIMEOUTS });

/** One transport per server, made again when an admin changes it */
let transport: { key: string; t: Transport } | undefined;

function transportFor(mail: Mail): Transport {
  const key = JSON.stringify(mail.transport);
  if (transport?.key !== key) {
    transport?.t.close();
    transport = { key, t: connect(mail) };
  }
  return transport.t;
}

/**
 * Try a mail server before it's saved: sign in to it, then send `to` an email if there's one. Returns what went
 * wrong, in words for whoever set it up, or null when it went.
 */
export async function tryMailServer(mail: Mail, to: { address: string; email: Email } | null): Promise<string | null> {
  const t = connect(mail);
  try {
    await t.verify();
    if (to) await t.sendMail({ from: mail.from, to: to.address, ...to.email });
    return null;
  } catch (err) {
    return mailProblem(err);
  } finally {
    t.close();
  }
}

/** A mail server's error, said plainly. Never the password: nodemailer's messages don't include it */
function mailProblem(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e.code === "EAUTH" || e.responseCode === 535) return "The server didn't accept that username and password.";
  if (e.code === "EDNS" || e.code === "ENOTFOUND") return "Couldn't find that server. Check its name.";
  if (e.code === "ETIMEDOUT" || e.code === "ECONNECTION" || e.code === "ESOCKET") return "Couldn't connect to that server. Check its name and port (usually 465 or 587).";
  if (e.responseCode && e.responseCode >= 500) return `The server refused the email: ${(e.message ?? "").slice(0, 200)}. Check the From address is one it lets you send from.`;
  return `That didn't work: ${(e.message ?? "unknown error").slice(0, 200)}`;
}

/**
 * Send one email. Never throws: an event still changes, and an invite still works, when the mail
 * server doesn't. Returns whether it was accepted.
 */
export async function sendEmail(to: string, email: Email): Promise<boolean> {
  if (!EMAIL) return false;
  try {
    await transportFor(EMAIL).sendMail({ from: EMAIL.from, to, ...email });
    return true;
  } catch (err) {
    // Not the address: logs aren't where people's emails should end up
    console.error(`Couldn't send "${email.subject}"`, err instanceof Error ? err.message.replaceAll(to, "(address)") : err);
    return false;
  }
}

/** Send several, a few at a time, so a small mail server isn't flooded */
export async function sendEmails(all: { to: string; email: Email }[]) {
  let sent = 0;
  for (let i = 0; i < all.length; i += 5) {
    const results = await Promise.all(all.slice(i, i + 5).map((m) => sendEmail(m.to, m.email)));
    sent += results.filter(Boolean).length;
  }
  return sent;
}
