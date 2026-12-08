/**
 * The mail server an admin sets on Group settings: what's stored, how the form is checked, and
 * the password, which is stored encrypted with the site's secret (BETTER_AUTH_SECRET) and never
 * sent back to the browser. Pure, so it's tested; settings-store.ts reads it with the rest of the
 * settings and src/config.ts holds the result as EMAIL.
 *
 * Sites set up before this keep working from SMTP_URL and EMAIL_FROM until an admin saves one here.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

type Env = Record<string, string | undefined>;

/** Its row in the setting table. Not one of the group's settings (src/lib/settings.ts), so it never reaches a page */
export const MAIL_SERVER_KEY = "mailServer";

/** What's stored. The password is sealed */
export type StoredMailServer = { host: string; port: number; user: string; pass: string; fromName: string | null; fromAddress: string };

/** What the form shows: everything but the password. `broken`: its password can't be opened with this secret */
export type MailServerForm = { host: string; port: number; user: string; fromName: string | null; fromAddress: string; broken: boolean };

/** How the site sends: a server set on the site, or SMTP_URL */
export type Mail = {
  transport: string | { host: string; port: number; secure: boolean; requireTLS: boolean; auth: { user: string; pass: string } };
  from: string;
  source: "site" | "env";
};

// ---------------------------------------------------------------------------
// The password, sealed
// ---------------------------------------------------------------------------

const keyFrom = (secret: string) => createHash("sha256").update(`boardroom:mail-server:${secret}`).digest();

/** Encrypt the password with the site's secret (AES-256-GCM) */
export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The password, or null when it wasn't sealed with this secret (the secret changed, or the row was edited) */
export function unseal(sealed: string, secret: string): string | null {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Reading it
// ---------------------------------------------------------------------------

function asStored(v: unknown): StoredMailServer | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Record<string, unknown>;
  const ok = typeof s.host === "string" && s.host && typeof s.port === "number" && typeof s.user === "string" && typeof s.pass === "string" && typeof s.fromAddress === "string" && s.fromAddress;
  return ok ? { host: s.host as string, port: s.port as number, user: s.user as string, pass: s.pass as string, fromName: typeof s.fromName === "string" && s.fromName ? s.fromName : null, fromAddress: s.fromAddress as string } : null;
}

/** A name in a From line, quoted when it has anything an address header would read as its own */
const fromLine = (name: string, address: string) => `${/[^\w '-]/.test(name) ? `"${name.replace(/["\\]/g, "")}"` : name} <${address}>`;

/**
 * How the site sends, if it can: the server saved on the site, or else SMTP_URL and EMAIL_FROM.
 * Links in emails need the site's address, so it's off without one. A saved server whose password
 * can't be opened is off too, rather than falling back to an older one: Group settings says so.
 */
export function resolveMail(stored: unknown, env: Env, o: { secret: string | undefined; siteUrl: string | undefined; siteName: string }): Mail | null {
  if (!o.siteUrl) return null;
  const s = asStored(stored);
  if (s) {
    const pass = o.secret ? unseal(s.pass, o.secret) : null;
    if (pass === null) return null;
    return {
      // 465 is TLS from the start; any other port has to upgrade with STARTTLS, so the password never goes in the clear
      transport: { host: s.host, port: s.port, secure: s.port === 465, requireTLS: s.port !== 465, auth: { user: s.user, pass } },
      from: fromLine(s.fromName ?? o.siteName, s.fromAddress),
      source: "site",
    };
  }
  const url = env.SMTP_URL?.trim();
  const from = env.EMAIL_FROM?.trim();
  return url && from ? { transport: url, from, source: "env" } : null;
}

/** The saved server and its password in the clear, or null when there's none or the password can't be opened */
export function savedServer(stored: unknown, secret: string | undefined): (Omit<StoredMailServer, "pass"> & { pass: string }) | null {
  const s = asStored(stored);
  const pass = s && secret ? unseal(s.pass, secret) : null;
  return s && pass !== null ? { ...s, pass } : null;
}

/** The saved server for the form, without its password */
export function mailServerForm(stored: unknown, secret: string | undefined): MailServerForm | null {
  const s = asStored(stored);
  if (!s) return null;
  return { host: s.host, port: s.port, user: s.user, fromName: s.fromName, fromAddress: s.fromAddress, broken: savedServer(s, secret) === null };
}

// ---------------------------------------------------------------------------
// Checking the form
// ---------------------------------------------------------------------------

export const MAIL_SERVER_FIELDS = ["host", "port", "user", "pass", "fromName", "fromAddress"] as const;
export type MailServerField = (typeof MAIL_SERVER_FIELDS)[number];

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * Check what an admin sent. A blank password keeps the one already saved, so the form never has
 * to show it, but only for the same server and username: the saved password is never sent
 * anywhere else. Returns the server with its password in the clear, for testing and then sealing.
 */
export function checkMailServer(
  input: Partial<Record<MailServerField, unknown>>,
  saved: { host: string; port: number; user: string; pass: string } | null,
): { ok: true; server: Omit<StoredMailServer, "pass"> & { pass: string } } | { ok: false; errors: Partial<Record<MailServerField, string>> } {
  const str = (k: MailServerField) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  const errors: Partial<Record<MailServerField, string>> = {};

  const host = str("host").toLowerCase();
  if (!HOST.test(host)) errors.host = "That isn't a server name. It looks like smtp.example.com.";

  const port = Number(str("port") || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.port = "Use a port number, usually 465 or 587.";

  const user = str("user");
  if (!user) errors.user = "Add the username your mail service gave you.";
  else if (user.length > 200) errors.user = "That's too long for a username.";

  // Passwords keep their spaces: Gmail's app passwords are shown with them, and work either way
  const typed = typeof input.pass === "string" ? input.pass : "";
  const sameServer = saved !== null && saved.host === host && saved.port === port && saved.user === user;
  const pass = typed.trim() ? typed : sameServer ? saved.pass : "";
  if (!pass) errors.pass = saved ? "Type the password again, since the server or username changed." : "Add the password your mail service gave you.";
  else if (pass.length > 500) errors.pass = "That's too long for a password.";

  const fromName = str("fromName");
  if (fromName.length > 60) errors.fromName = "Keep it under 61 characters.";

  const fromAddress = str("fromAddress");
  if (!ADDRESS.test(fromAddress) || fromAddress.length > 200) errors.fromAddress = "That isn't an email address.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, server: { host, port, user, pass, fromName: fromName || null, fromAddress } };
}
