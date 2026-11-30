import { describe, expect, it } from "vitest";
import { checkMailServer, mailServerForm, resolveMail, savedPassword, seal, unseal } from "./mail-server";

const secret = "a-site-secret";
const site = { secret, siteUrl: "https://games.example.com", siteName: "Meeple Club" };
const stored = (pass = "hunter2") => ({ host: "smtp.example.com", port: 465, user: "resend", pass: seal(pass, secret), fromName: null, fromAddress: "games@example.com" });

describe("seal", () => {
  it("opens with the same secret", () => {
    expect(unseal(seal("app password with spaces", secret), secret)).toBe("app password with spaces");
  });

  it("doesn't open with another secret, or once it's been changed", () => {
    const sealed = seal("hunter2", secret);
    expect(unseal(sealed, "another-secret")).toBeNull();
    expect(unseal(sealed.slice(0, -2) + (sealed.endsWith("AA") ? "BB" : "AA"), secret)).toBeNull();
    expect(unseal("hunter2", secret)).toBeNull();
  });

  it("never stores the password as it was typed", () => {
    expect(seal("hunter2", secret)).not.toContain("hunter2");
    expect(seal("hunter2", secret)).not.toBe(seal("hunter2", secret));
  });
});

describe("resolveMail", () => {
  it("uses the server saved on the site, from the site's name", () => {
    const mail = resolveMail(stored(), { SMTP_URL: "smtps://u:p@old.example.com:465", EMAIL_FROM: "Old <old@example.com>" }, site);
    expect(mail).toEqual({
      transport: { host: "smtp.example.com", port: 465, secure: true, auth: { user: "resend", pass: "hunter2" } },
      from: "Meeple Club <games@example.com>",
      source: "site",
    });
  });

  it("uses STARTTLS on any port but 465", () => {
    const mail = resolveMail({ ...stored(), port: 587 }, {}, site);
    expect(mail?.transport).toMatchObject({ port: 587, secure: false });
  });

  it("quotes a From name with punctuation in it", () => {
    expect(resolveMail({ ...stored(), fromName: "Sam's Games, Inc." }, {}, site)?.from).toBe('"Sam\'s Games, Inc." <games@example.com>');
  });

  it("falls back to SMTP_URL and EMAIL_FROM with nothing saved", () => {
    expect(resolveMail(null, { SMTP_URL: "smtps://u:p@smtp.example.com:465", EMAIL_FROM: "Games <games@example.com>" }, site)).toEqual({
      transport: "smtps://u:p@smtp.example.com:465",
      from: "Games <games@example.com>",
      source: "env",
    });
    expect(resolveMail(null, { SMTP_URL: "smtps://u:p@smtp.example.com:465" }, site)).toBeNull();
  });

  it("is off without the site's address, or when the saved password can't be opened", () => {
    expect(resolveMail(stored(), {}, { ...site, siteUrl: undefined })).toBeNull();
    expect(resolveMail(stored(), { SMTP_URL: "smtps://u:p@smtp.example.com:465", EMAIL_FROM: "a@example.com" }, { ...site, secret: "changed" })).toBeNull();
  });
});

describe("mailServerForm", () => {
  it("leaves the password out, and says when it can't be opened", () => {
    const form = mailServerForm(stored(), secret);
    expect(form).toEqual({ host: "smtp.example.com", port: 465, user: "resend", fromName: null, fromAddress: "games@example.com", broken: false });
    expect(JSON.stringify(form)).not.toContain("v1.");
    expect(mailServerForm(stored(), "changed")?.broken).toBe(true);
    expect(mailServerForm(null, secret)).toBeNull();
    expect(savedPassword(stored("pw"), secret)).toBe("pw");
  });
});

describe("checkMailServer", () => {
  const good = { host: " SMTP.Resend.com ", port: "465", user: "resend", pass: "re_123", fromName: "", fromAddress: "games@example.com" };

  it("tidies what's typed", () => {
    expect(checkMailServer(good, null)).toEqual({ ok: true, server: { host: "smtp.resend.com", port: 465, user: "resend", pass: "re_123", fromName: null, fromAddress: "games@example.com" } });
  });

  it("keeps the saved password when none is typed", () => {
    const checked = checkMailServer({ ...good, pass: "" }, { pass: "saved" });
    expect(checked.ok && checked.server.pass).toBe("saved");
    expect(checkMailServer({ ...good, pass: "" }, null)).toMatchObject({ ok: false, errors: { pass: expect.any(String) } });
  });

  it("says what's wrong with each field", () => {
    const checked = checkMailServer({ host: "smtp example", port: "99999", user: "", pass: "x", fromName: "", fromAddress: "games" }, null);
    expect(checked.ok).toBe(false);
    expect(!checked.ok && Object.keys(checked.errors).sort()).toEqual(["fromAddress", "host", "port", "user"]);
  });
});
