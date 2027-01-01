// Words, checks and layout of emails. No Deno or network calls, so it is unit-tested (mail_text_test.ts).
export const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const isEmail = (v: unknown) => /^[^\s@<>",;]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(String(v ?? "")) && String(v).length <= 254;
/** A public mail server name: never an IP address, this machine or an internal name. */
export const isMailHost = (v: unknown) => { const h = String(v ?? "").toLowerCase(); return h.length <= 253 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h) && !/\.(local|localhost|internal|lan|home|corp|test|invalid)$/.test(h); };
/** Ports the hosting lets through. 465 and 2465 are encrypted from the start, 2525 and 2587 switch to it. */
export const MAIL_PORTS = [465, 2465, 2525, 2587];
/** Microsoft's own mailboxes only take messages on port 587, which the hosting blocks. */
export const isBlockedHost = (v: unknown) => /(^|\.)(office365\.com|smtp-mail\.outlook\.com|outlook\.office365\.com)$/i.test(String(v ?? ""));

export function letter(subject: string, message: string, action?: { url: string; label: string }) {
  const ok = action && /^https?:\/\//i.test(action.url);
  const html = `<div style="background:#f6f5f2;padding:24px 12px"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4e1da;border-top:4px solid #945f08;border-radius:10px;padding:26px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#17212b"><h1 style="font-size:20px;line-height:1.35;margin:0 0 14px">${escapeHtml(subject)}</h1><p style="margin:0 0 18px">${escapeHtml(message).replace(/\r?\n/g, "<br>")}</p>${ok ? `<p style="margin:0 0 18px"><a href="${escapeHtml(action!.url)}" style="display:inline-block;background:#945f08;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${escapeHtml(action!.label)}</a></p>` : ""}<p style="margin:0;padding-top:14px;border-top:1px solid #e4e1da;font-size:13px;color:#5b5a55">AH Consult Ltd &middot; AH Student Hub</p></div></div>`;
  return { html, text: `${subject}\n\n${message}${ok ? `\n\n${action!.label}: ${action!.url}` : ""}\n\nAH Consult Ltd - AH Student Hub` };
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
export function authLetter(base: string, d: { email_action_type?: string; token_hash?: string; redirect_to?: string }) {
  const kind = String(d.email_action_type ?? ""), words = Object.hasOwn(AUTH, kind) ? AUTH[kind] : null; if (!words || !d.token_hash) return null;
  const url = `${base.replace(/\/$/, "")}/auth/v1/verify?token=${encodeURIComponent(d.token_hash)}&type=${kind}&redirect_to=${encodeURIComponent(d.redirect_to ?? "")}`;
  return { subject: words[0], ...letter(words[0], words[1], { url, label: words[2] }) };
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
