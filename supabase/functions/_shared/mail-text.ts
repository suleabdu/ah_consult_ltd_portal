// Words, checks and layout of emails. No Deno or network calls, so it is unit-tested (mail_text_test.ts).
export const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const isEmail = (v: unknown) => /^[^\s@<>",;]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(v ?? "")) && String(v).length <= 254;
/** A public mail server name: never an IP address, this machine or an internal name. */
export const isMailHost = (v: unknown) => { const h = String(v ?? "").toLowerCase(); return h.length <= 253 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h) && !/\.(local|localhost|internal|lan|home|corp|test|invalid)$/.test(h); };
/** Ports the hosting lets through. 465 and 2465 are encrypted from the start, 2525 and 2587 switch to it. */
export const MAIL_PORTS = [465, 2465, 2525, 2587];
/** Microsoft's own mailboxes only take messages on port 587, which the hosting blocks. */
export const isBlockedHost = (v: unknown) => /(^|\.)(office365\.com|smtp-mail\.outlook\.com|outlook\.office365\.com)$/i.test(String(v ?? ""));

/** The design that an administrator chose for every email (migration 144). */
export type Look = { style: "plain" | "band"; align: "left" | "center"; color: string; logo: string | null; name: string; tagline: string; greeting: string; closing: string; note: string; contact: string[] };
export const LIVE_SITE = "https://ahconsultportal.vercel.app";
export const PLAIN_LOOK: Look = { style: "plain", align: "left", color: "#945f08", logo: null, name: "AH Student Hub", tagline: "", greeting: "", closing: "", note: "", contact: [] };
/** Reads a design from the database or the design page. Anything that does not fit falls back, so an email is never lost to its looks. */
export function readLook(base: string, row: any): Look {
  const d = row?.design && typeof row.design === "object" ? row.design : {}, c = row?.contact ?? {}, text = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";
  const own = /^email\/[a-z0-9-]{8,60}\.(png|jpg)$/.test(String(d.logo_path ?? "")) ? `${base.replace(/\/$/, "")}/storage/v1/object/public/site-assets/${d.logo_path}` : null;
  return { style: d.style === "band" ? "band" : "plain", align: d.align === "center" ? "center" : "left", color: /^#[0-9a-f]{6}$/.test(d.color) ? d.color : PLAIN_LOOK.color, logo: d.show_logo === false ? null : own ?? LIVE_SITE + "/assets/brand/ah-logo.png",
    name: text(d.name, 60), tagline: text(d.tagline, 100), greeting: text(d.greeting, 80), closing: text(d.closing, 300), note: text(d.note, 300), contact: ["address", "phone", "email", "website"].filter((k) => Array.isArray(d.show) && d.show.includes(k)).map((k) => text(c[k], 200).replace(/\s*\n\s*/g, ", ")).filter(Boolean) };
}
/** Black or white, whichever reads better on the chosen colour. */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5 ? "#ffffff" : "#000000";
}
/** A first name for the greeting. People type their own name, so only letters are kept: it can never carry a link. */
export function firstName(full: unknown): string {
  const words = String(full ?? "").normalize("NFC").trim().split(/\s+/).filter((w) => !/^(mr|mrs|miss|ms|dr|prof|engr|arc|alh|alhaji|hajiya|mal|mallam|malam)\.?$/i.test(w)), w = words[0] ?? "";
  return /^[\p{L}\p{M}'’-]{2,30}$/u.test(w) ? w : "";
}

export function letter(subject: string, message: string, action?: { url: string; label: string }, look: Look = PLAIN_LOOK, person = "") {
  const ok = action && /^https?:\/\//i.test(action.url), ink = inkOn(look.color), band = look.style === "band", lines = (v: string) => escapeHtml(v).replace(/\r?\n/g, "<br>");
  const hello = !look.greeting || /^\s*(dear|hello|hi|good (morning|afternoon|evening|day))\b/i.test(message) ? "" : person ? look.greeting.replace(/\{name\}/gi, () => person) : look.greeting.replace(/\s*\{name\}/gi, "");
  const bye = /\b(regards|sincerely|faithfully)\b[^.]{0,80}$/i.test(message) ? "" : look.closing;
  const p = (html: string, more = "") => `<p style="margin:0 0 18px;${more}">${html}</p>`;
  const logo = look.logo ? `<img src="${escapeHtml(look.logo)}" alt="${escapeHtml(look.name || "AH Consult Ltd")}" height="48" style="display:inline-block;height:48px;width:auto;max-width:220px;border:0;${band ? "background:#ffffff;padding:8px 10px;border-radius:8px;" : ""}">` : "";
  const title = look.name ? `<div style="font-size:18px;line-height:1.3;font-weight:bold;color:${band ? ink : "#17212b"};${logo ? "padding-top:10px;" : ""}">${escapeHtml(look.name)}</div>` : "", tag = look.tagline ? `<div style="font-size:13px;line-height:1.4;color:${band ? ink : "#5b5a55"}">${escapeHtml(look.tagline)}</div>` : "";
  const head = logo || title || tag ? `<tr><td align="${look.align}" style="padding:20px 26px;text-align:${look.align};${band ? `background:${look.color};` : "border-bottom:1px solid #e4e1da;"}">${logo}${title}${tag}</td></tr>` : "";
  const foot = [look.note && lines(look.note), look.contact.map(escapeHtml).join(" &middot; "), "AH Consult Ltd &middot; AH Student Hub"].filter(Boolean).map((x) => `<div style="padding-top:6px">${x}</div>`).join("");
  const html = `<div style="background:#f6f5f2;padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e1da;border-top:4px solid ${look.color};border-collapse:separate;border-radius:10px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#17212b">${head}<tr><td style="padding:26px;font-size:16px;line-height:1.6;color:#17212b"><h1 style="font-size:20px;line-height:1.35;margin:0 0 14px;color:#17212b">${escapeHtml(subject)}</h1>${hello ? p(escapeHtml(hello)) : ""}${p(lines(message))}${ok ? p(`<a href="${escapeHtml(action!.url)}" style="display:inline-block;background:${look.color};color:${ink};text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${escapeHtml(action!.label)}</a>`) : ""}${bye ? p(lines(bye), "margin-bottom:0;") : ""}</td></tr><tr><td align="${look.align}" style="padding:12px 26px 20px;border-top:1px solid #e4e1da;font-size:13px;line-height:1.5;color:#5b5a55;text-align:${look.align};word-break:break-word">${foot}</td></tr></table></div>`;
  return { html, text: [subject, hello, message, ok ? `${action!.label}: ${action!.url}` : "", bye, [look.note, look.contact.join(" | "), "AH Consult Ltd - AH Student Hub"].filter(Boolean).join("\n")].filter(Boolean).join("\n\n") };
}
/** Three emails as people get them, for the design page and its test. */
export function sampleLetter(kind: unknown, look: Look, person: string) {
  const url = LIVE_SITE + "/student-login";
  const [subject, message, label] = kind === "password" ? [AUTH.recovery[0], AUTH.recovery[1], AUTH.recovery[2]] : kind === "account" ? ["Your AH Student Hub account is ready", "An account was opened at the AH Student Hub with this email address. Sign in with this address and the password you chose. If you did not open it, please tell the office.", ""]
    : ["Your result is ready", "Your result for AutoCAD Essentials has been published. Open the Student Portal to see it and to print your result slip.", "Open AH Student Hub"];
  return { subject, ...letter(subject, message, label ? { url, label } : undefined, look, person) };
}

/** What went wrong, in plain words. "sender" means the mailbox itself, so every other email would fail too. */
export function mailProblem(e: any): { sender: boolean; message: string } {
  const code = String(e?.code ?? ""), status = Number(e?.responseCode ?? e?.status ?? 0);
  if (code === "EAUTH" || status === 401 || status === 403 || status === 535 || status === 534 || status === 525) return { sender: true, message: "The mailbox refused the sign-in. Check the user name and the password or key." };
  if (status === 402) return { sender: true, message: "The email platform has no credit left. Top it up, or wait for the next free emails." };
  if (["EDNS", "ENOTFOUND"].includes(code)) return { sender: true, message: "The mail server was not found. Check its name." };
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNREFUSED", "ECONNRESET", "ETLS"].includes(code) || e?.name === "TimeoutError") return { sender: true, message: "The mail server did not answer securely. Check its name and port." };
  if (code === "EENVELOPE" && status === 0) return { sender: false, message: "The address was not accepted." };
  return { sender: false, message: "The mail server refused this email" + (status ? ` (${status})` : "") + "." };
}

/** For the administrator who is testing a sender: what to put right on that platform, and what its server answered. Never the key. */
export function signInHelp(s: { provider: string; host?: string | null; username?: string | null; from_email: string; secret: string }, e: any): string {
  const p = mailProblem(e), status = Number(e?.responseCode ?? e?.status ?? 0), said = String(e?.response ?? e?.detail ?? "");
  const host = String(s.host ?? "").toLowerCase(), key = s.secret, at = (d: string) => host === d || host.endsWith("." + d);
  const blocked = status === 525 || /(unauthori[sz]ed|not authori[sz]ed|unknown|unrecogni[sz]ed) ip|ip address/i.test(said);
  const hide = [key, btoa(unescape(encodeURIComponent(key)))].filter((x) => x.length > 2);
  const answer = hide.reduce((t, x) => t.split(x).join("…"), said).replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160), tail = answer ? ` The platform answered: “${answer}”.` : status ? ` The platform answered with code ${status}.` : "";
  if (!p.sender && !blocked) return p.message + tail;
  if (!blocked && !p.message.startsWith("The mailbox refused")) return p.message;
  let help = "Check the user name and the password or key.";
  if (s.provider === "brevo" || at("brevo.com") || at("sendinblue.com")) help = blocked ? "Brevo blocked the portal’s server because it does not know its address. The address can change, so in Brevo open Settings, Security, Authorized IPs and turn off the blocking of unknown addresses, for API keys and for SMTP keys. Then test again."
    : s.provider === "brevo" ? (key.startsWith("xsmtpsib-") ? "This is a Brevo SMTP key. Choose Brevo with an SMTP key in the list, or create an API key, which starts with xkeysib-." : "Use an API key from Brevo: SMTP & API, then API keys. It starts with xkeysib-. Copy all of it, and check that it was not deleted.")
    : key.startsWith("xkeysib-") ? "This is a Brevo API key. Choose Brevo with an API key in the list, and enter the same key there."
    : host === String(s.username ?? "").toLowerCase() ? "The user name is the name of the mail server. Use the SMTP login that Brevo shows under SMTP & API."
    : "In Brevo, open SMTP & API and copy the Login on the SMTP tab, which is often not your own email address. Use an SMTP key, which starts with xsmtpsib-, not your Brevo password.";
  else if (blocked) help = "The platform blocked the portal’s server because it does not know its address. Turn off its list of allowed IP addresses, then test again.";
  else if (s.provider === "gmail") help = (/^[a-z]{16}$/i.test(key) ? "The app password is not accepted. It may have been removed, or belong to another Google account. Create a new one in the account of " + s.from_email + "." : "Google needs an app password of 16 letters here, not the normal password.") + " If Google does not offer app passwords for this account, choose another platform, such as Brevo.";
  else if (/(^|\.)zoho\.[a-z.]+$/.test(host)) help = "Use the full email address and, with two-step sign-in, an app password made in Zoho. A paid Zoho account with your own domain uses another server: choose that in the list. Zoho shows your server in its mail settings, under Server Configuration.";
  else if (at("sendgrid.net")) help = key.startsWith("SG.") ? "SendGrid did not accept the API key. Create one that may send mail." : "A SendGrid API key starts with SG. Create one that may send mail, and copy all of it.";
  else if (at("mailgun.org")) help = "Use the SMTP login and password of your domain in Mailgun, not the ones you sign in to Mailgun with. A domain in the EU region uses the server smtp.eu.mailgun.org: choose Add another platform for it.";
  else if (at("mailjet.com")) help = "The user name is the Mailjet API key and the password is its Secret key.";
  else if (s.provider === "resend") help = key.startsWith("re_") ? "Check that the key is still active, may send, and that the domain of " + s.from_email + " is verified in Resend." : "A Resend API key starts with re_.";
  return "The platform refused the sign-in. " + help + tail;
}

const AUTH: Record<string, [string, string, string]> = {
  recovery: ["Choose a new password", "You asked to reset your password. Press the button to choose a new one. The link works once and for one hour. If you did not ask for this, ignore this email.", "Choose a new password"],
  invite: ["You are invited to the AH Consult staff portal", "An administrator has invited you to join. Press the button to accept and set your password.", "Accept the invitation"],
  signup: ["Confirm your email address", "Press the button to confirm your email address and finish creating your account.", "Confirm my email"],
  magiclink: ["Your sign-in link", "Press the button to sign in. The link works once. If you did not ask for it, ignore this email.", "Sign in"],
};
/** The sign-in emails: the link goes through the sign-in service, which checks the return address again. */
export function authLetter(base: string, d: { email_action_type?: string; token_hash?: string; redirect_to?: string }, look?: Look, person = "") {
  const kind = String(d.email_action_type ?? ""), words = Object.hasOwn(AUTH, kind) ? AUTH[kind] : null; if (!words || !d.token_hash) return null;
  const url = `${base.replace(/\/$/, "")}/auth/v1/verify?token=${encodeURIComponent(d.token_hash)}&type=${kind}&redirect_to=${encodeURIComponent(d.redirect_to ?? "")}`;
  return { subject: words[0], ...letter(words[0], words[1], { url, label: words[2] }, look, person) };
}

/** Checks that a request really comes from the sign-in service (Standard Webhooks signature, five minutes). */
export async function signedBy(secret: string, headers: Headers, body: string, now = Date.now()): Promise<boolean> {
  const id = headers.get("webhook-id") ?? "", ts = headers.get("webhook-timestamp") ?? "", sent = headers.get("webhook-signature") ?? "";
  if (!secret || !id || !/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  let raw: Uint8Array<ArrayBuffer>; try { raw = Uint8Array.from(atob(secret.replace(/^v1,/, "").replace(/^whsec_/, "")), (c) => c.charCodeAt(0)); } catch { return false; }
  if (raw.length < 16) return false;
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const part of sent.split(" ")) {
    const [v, s] = part.split(","); if (v !== "v1" || !s) continue;
    try { if (await crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), new TextEncoder().encode(`${id}.${ts}.${body}`))) return true; } catch { /* not a signature */ }
  }
  return false;
}
