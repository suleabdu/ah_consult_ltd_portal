// Sends email through the sender an administrator saved in Settings (table email_sender). The hosting blocks ports 25 and 587, so only the ports in MAIL_PORTS are used, and always encrypted.
import { decryptText } from "./crypto.ts";
import { type Look, PLAIN_LOOK, readLook } from "./mail-text.ts";
export type Sender = { provider: string; host: string | null; port?: number | null; username: string | null; from_email: string; from_name: string; secret: string };
export type Mail = { to: string; cc?: string[]; bcc?: string[]; subject: string; html: string; text: string };

export async function loadSender(db: any, activeOnly = true): Promise<Sender | null> {
  const { data, error } = await db.from("email_sender").select("*").eq("id", true).maybeSingle();
  if (error) throw new Error("The email sender could not be read.");
  if (!data?.access_token_enc || (activeOnly && !data.active)) return null;
  return { provider: data.provider, host: data.host, port: data.port, username: data.username, from_email: data.from_email, from_name: data.from_name, secret: await decryptText(data.access_token_enc) };
}

/** The design of every email. If it cannot be read, the plain one is used: an email is never held back by its looks. */
export async function loadLook(db: any): Promise<Look> {
  try { const { data, error } = await db.rpc("email_design_now"); if (error || !data) return PLAIN_LOOK; return readLook(Deno.env.get("SUPABASE_URL") ?? "", data); } catch { return PLAIN_LOOK; }
}

/** Opens the sender once; call send() for each email, then close(). */
export async function openMailer(s: Sender, timeout = 15000): Promise<{ send(m: Mail): Promise<string | null>; close(): void }> {
  if (s.provider === "resend") return {
    async send(m) {
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${s.secret}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: `${s.from_name.replace(/["<>\r\n]/g, "")} <${s.from_email}>`, to: [m.to], cc: m.cc, bcc: m.bcc, subject: m.subject, html: m.html, text: m.text }), signal: AbortSignal.timeout(timeout) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error("resend"), { status: r.status, detail: typeof d?.message === "string" ? d.message : "" }); return d?.id ?? null;
    }, close() {},
  };
  // Brevo's own web address with an API key: no user name, and no mail port to be blocked.
  if (s.provider === "brevo") return {
    async send(m) {
      const many = (x?: string[]) => x?.length ? x.map((email) => ({ email })) : undefined;
      const r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": s.secret, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ sender: { name: s.from_name, email: s.from_email }, to: [{ email: m.to }], cc: many(m.cc), bcc: many(m.bcc), subject: m.subject, htmlContent: m.html, textContent: m.text }), signal: AbortSignal.timeout(timeout) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error("brevo"), { status: r.status, detail: typeof d?.message === "string" ? d.message : "" }); return d?.messageId ?? null;
    }, close() {},
  };
  const { default: nodemailer } = await import("npm:nodemailer@7.0.11");
  // 2525 and 2587 start plain and must switch to encryption before the password is sent; without it nothing is sent.
  const port = s.provider === "smtp" ? s.port ?? 465 : 465, secure = port === 465 || port === 2465;
  const box = nodemailer.createTransport({ host: s.provider === "gmail" ? "smtp.gmail.com" : s.host!, port, secure, requireTLS: !secure, pool: true, maxConnections: 1, auth: { user: s.username || s.from_email, pass: s.secret }, connectionTimeout: timeout, greetingTimeout: timeout, socketTimeout: timeout, disableFileAccess: true, disableUrlAccess: true } as any);
  return {
    async send(m) { const r: any = await box.sendMail({ from: { name: s.from_name, address: s.from_email }, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, html: m.html, text: m.text }); return r?.messageId ?? null; },
    close() { box.close(); },
  };
}
