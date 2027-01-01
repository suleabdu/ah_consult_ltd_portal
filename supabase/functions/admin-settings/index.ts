// Administrator-only: payment methods (secrets encrypted), staff access codes, staff authenticator reset.
import { admin, json, safe, userFrom, sessionAal, withinRateLimit } from "../_shared/lib.ts";
import { decryptText, encryptText, sha256Hex } from "../_shared/crypto.ts";
import { loadLook, loadSender, openMailer } from "../_shared/mailer.ts";
import { firstName, isBlockedHost, isEmail, isMailHost, letter, MAIL_PORTS, readLook, sampleLetter, signInHelp } from "../_shared/mail-text.ts";
import { loadProvider, testProvider } from "../_shared/pay.ts";
const CONFIG_KEYS: Record<string, string[]> = { manual: ["bank_name", "account_name", "account_number"], monnify: ["contract_code", "base_url"], upperlink: ["merchant_id", "init_url", "verify_url", "verify_method", "auth_style", "auth_header", "redirect_url"] };
const SECRET_KEYS: Record<string, string[]> = { manual: [], monnify: ["api_key", "secret_key"], upperlink: ["secret_key"] };
const ROLES = ["administrator", "registrar", "finance", "academic", "hr", "operations", "tutor", "viewer"];
Deno.serve(safe(async (req) => {
  const user = await userFrom(req); if (!user) return json({ error: "Please sign in again." }, 401);
  const db = admin();
  const { data: me } = await db.from("staff").select("id,full_name,role,status").eq("id", user.id).maybeSingle();
  if (!me || me.status !== "approved" || me.role !== "administrator") return json({ error: "Only administrators can change these settings." }, 403);
  const b = await req.json(), audit = (action: string, target: string, note = "") => db.from("audit_log").insert({ actor: me.id, actor_name: me.full_name, action, target, note });
  const url = (v: unknown) => { const t = String(v ?? "").trim(); if (t && !/^https:\/\/[^\s]+$/.test(t)) throw new Error("Web addresses must start with https://"); return t; };

  if (b.action === "provider_save") {
    const kind = String(b.kind); if (!CONFIG_KEYS[kind]) return json({ error: "Unknown payment method type." }, 422);
    if (!["test", "live"].includes(b.mode)) return json({ error: "Choose Test or Live mode." }, 422);
    const label = String(b.label ?? "").trim().slice(0, 80); if (!label) return json({ error: "Give this method a name." }, 422);
    const config: Record<string, string> = {}; for (const k of CONFIG_KEYS[kind]) { const v = String((b.config ?? {})[k] ?? "").trim().slice(0, 300); config[k] = /url$/.test(k) ? url(v) : v; }
    let existing: any = null; if (b.id) { const r = await db.from("payment_providers").select("*").eq("id", b.id).maybeSingle(); existing = r.data; if (!existing) return json({ error: "Payment method not found." }, 404); }
    const secrets_enc = { ...(existing?.secrets_enc ?? {}) }, secret_hints = { ...(existing?.secret_hints ?? {}) };
    for (const k of SECRET_KEYS[kind]) { const v = String((b.secrets ?? {})[k] ?? "").trim(); if (v) { secrets_enc[k] = await encryptText(v); secret_hints[k] = "\u2022\u2022\u2022\u2022" + v.slice(-4); } }
    const row = { kind, label, mode: b.mode, enabled: b.enabled !== false, config, secrets_enc, secret_hints, updated_at: new Date().toISOString(), updated_by: me.id };
    let id = b.id;
    if (existing) { const { error } = await db.from("payment_providers").update(row).eq("id", id); if (error) return json({ error: error.message }, 500); }
    else { const { data, error } = await db.from("payment_providers").insert(row).select("id").single(); if (error) return json({ error: error.message }, 500); id = data.id; }
    if (b.makeDefault) { await db.from("payment_providers").update({ is_default: false }).neq("id", id); await db.from("payment_providers").update({ is_default: true, enabled: true }).eq("id", id); }
    await audit("payment_method_saved", `${label} (${b.mode})`, b.makeDefault ? "set as default" : ""); return json({ ok: true, id });
  }
  if (b.action === "provider_default") {
    const { data: p } = await db.from("payment_providers").select("id,label,mode").eq("id", b.id).maybeSingle(); if (!p) return json({ error: "Not found." }, 404);
    await db.from("payment_providers").update({ is_default: false }).neq("id", b.id); await db.from("payment_providers").update({ is_default: true, enabled: true }).eq("id", b.id);
    await audit("payment_method_default", `${p.label} (${p.mode})`); return json({ ok: true });
  }
  if (b.action === "provider_toggle") { await db.from("payment_providers").update({ enabled: !!b.enabled }).eq("id", b.id).eq("is_default", false); await audit("payment_method_toggle", String(b.id), b.enabled ? "enabled" : "disabled"); return json({ ok: true }); }
  if (b.action === "provider_delete") {
    const { data: p } = await db.from("payment_providers").select("label,mode,is_default").eq("id", b.id).maybeSingle(); if (!p) return json({ error: "Not found." }, 404);
    if (p.is_default) return json({ error: "This is the active method. Make another method the default first." }, 422);
    await db.from("payment_providers").delete().eq("id", b.id); await audit("payment_method_deleted", `${p.label} (${p.mode})`); return json({ ok: true });
  }
  if (b.action === "provider_test") { const p = await loadProvider(db, b.id, true); if (!p) return json({ error: "Not found." }, 404); return json(await testProvider(p)); }

  // The design of every email: shown exactly as it will be sent, and sent as a test to an address of the administrator's choice.
  if (b.action === "email_preview" || b.action === "email_test") {
    const now = await db.rpc("email_design_now"); if (now.error) return json({ error: "The design could not be read. Try again." }, 503);
    const look = readLook(Deno.env.get("SUPABASE_URL") ?? "", { ...now.data, design: b.design ?? now.data.design });
    if (b.action === "email_preview") { const m = sampleLetter(b.sample, look, "Amina"); return json({ subject: m.subject, html: m.html }); }
    const to = String(b.to ?? user.email ?? "").trim(); if (!isEmail(to)) return json({ error: "Enter the email address for the test." }, 422);
    if (!await withinRateLimit(db, "email-sender:" + me.id, 10, 900)) return json({ error: "Too many tests. Wait 15 minutes and try again." }, 429);
    const sender = await loadSender(db, false); if (!sender) return json({ error: "Set up the email sender first." }, 422);
    let mailer: Awaited<ReturnType<typeof openMailer>> | null = null;
    try { mailer = await openMailer(sender); const m = sampleLetter(b.sample, look, firstName(me.full_name)); await mailer.send({ to, subject: "Test: " + m.subject, html: m.html, text: m.text }); }
    catch (e) { return json({ error: signInHelp(sender, e) }, 422); } finally { mailer?.close(); }
    await audit("email_test_sent", to, "Design of the emails"); return json({ ok: true, tested_to: to });
  }

  // The email sender. Nothing is saved unless a test email really goes out to the signed-in administrator.
  if (b.action === "email_save") {
    const provider = String(b.provider ?? ""), from_email = String(b.from_email ?? "").trim(), from_name = String(b.from_name ?? "").replace(/[\r\n<>"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "AH Student Hub";
    if (!["gmail", "smtp", "resend", "brevo"].includes(provider)) return json({ error: "Choose how emails are sent." }, 422);
    if (!isEmail(from_email)) return json({ error: "Enter the email address that messages come from." }, 422);
    const host = provider === "smtp" ? String(b.host ?? "").trim().toLowerCase() : null, username = provider === "smtp" ? String(b.username ?? "").trim().slice(0, 254) || null : null;
    if (provider === "smtp" && !isMailHost(host)) return json({ error: "Enter the mail server name, for example mail.example.com." }, 422);
    if (isBlockedHost(host)) return json({ error: "Microsoft mailboxes only accept a port that this server cannot use. Choose another platform." }, 422);
    const port = provider === "smtp" ? Number(b.port ?? 465) : 465; if (!MAIL_PORTS.includes(port)) return json({ error: "Choose one of the listed ports." }, 422);
    const platform = provider === "smtp" ? String(b.platform ?? "").replace(/[\r\n<>"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || null : null;
    if (!user.email) return json({ error: "Your account has no email address for the test." }, 422);
    if (!await withinRateLimit(db, "email-sender:" + me.id, 10, 900)) return json({ error: "Too many tests. Wait 15 minutes and try again." }, 429);
    const old = await db.from("email_sender").select("*").eq("id", true).maybeSingle(); if (old.error) return json({ error: "The current sender could not be read. Try again." }, 503);
    let secret = String(b.secret ?? "").trim(); if (provider === "gmail") secret = secret.replace(/\s+/g, "");
    // A saved password is only used again for the same mailbox, so it can never be sent to another server.
    if (!secret) {
      const o = old.data; if (!o?.access_token_enc || o.provider !== provider || o.host !== host || o.username !== username || o.from_email.toLowerCase() !== from_email.toLowerCase()) return json({ error: provider === "resend" || provider === "brevo" ? "Enter the API key." : "Enter the password." }, 422);
      secret = await decryptText(o.access_token_enc);
    }
    if (secret.length > 500) return json({ error: "This password is too long." }, 422);
    let mailer: Awaited<ReturnType<typeof openMailer>> | null = null;
    try {
      mailer = await openMailer({ provider, host, port, username, from_email, from_name, secret }); const subject = "Your email sender works";
      await mailer.send({ to: user.email, subject, ...letter(subject, "This is the test from Settings in the AH Student Hub. Students and staff will receive messages from this address.", undefined, await loadLook(db), firstName(me.full_name)) });
    } catch (e) { console.warn("email sender test:", platform || provider, port, (e as any)?.code ?? "", (e as any)?.responseCode ?? (e as any)?.status ?? ""); return json({ error: signInHelp({ provider, host, username, from_email, secret }, e) }, 422); } finally { mailer?.close(); }
    const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "") + "/functions/v1/communication-worker", now = new Date().toISOString();
    const k = await db.from("communication_worker_key").upsert({ id: true, url }); if (k.error) return json({ error: "The sender could not be saved. Try again." }, 503);
    const { error } = await db.from("email_sender").upsert({ id: true, provider, platform, host, port, username, from_email, from_name, access_token_enc: await encryptText(secret), secret_hint: "\u2022\u2022\u2022\u2022" + (secret.length > 11 ? secret.slice(-2) : ""), active: old.data?.active === true, tested_at: now, tested_to: user.email, last_error: null, last_error_at: null, paused_until: null, updated_at: now, updated_by: me.id });
    if (error) return json({ error: "The sender could not be saved. Try again." }, 503);
    await audit("email_sender_saved", from_email, platform || provider); return json({ ok: true, tested_to: user.email });
  }

  if (b.action === "code_create") {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => alphabet[x % alphabet.length]).join("");
    const code = String(b.custom ?? "").trim() || `AHC-${rnd()}-${rnd()}-${rnd()}`; if (code.length < 8) return json({ error: "A code must be at least 8 characters." }, 422);
    const roles = Array.isArray(b.allowedRoles) && b.allowedRoles.length ? b.allowedRoles.filter((r: string) => ROLES.includes(r)) : null;
    const exp = Number(b.expiresDays) > 0 ? new Date(Date.now() + Number(b.expiresDays) * 864e5).toISOString() : null, max = Number(b.maxUses) > 0 ? Number(b.maxUses) : null;
    const { error } = await db.from("access_codes").insert({ label: String(b.label ?? "Staff code").slice(0, 80), code_hash: await sha256Hex(code), hint: "\u2022\u2022\u2022\u2022" + code.slice(-4), allowed_roles: roles, max_uses: max, expires_at: exp, created_by: me.id });
    if (error) return json({ error: /duplicate/.test(error.message) ? "That code already exists." : error.message }, 422);
    await audit("access_code_created", String(b.label ?? "Staff code")); return json({ ok: true, code });   // shown once, never stored in readable form
  }
  if (b.action === "code_toggle") { await db.from("access_codes").update({ active: !!b.active }).eq("id", b.id); await audit("access_code_toggle", String(b.id), b.active ? "enabled" : "disabled"); return json({ ok: true }); }
  if (b.action === "code_delete") { await db.from("access_codes").delete().eq("id", b.id); await audit("access_code_deleted", String(b.id)); return json({ ok: true }); }
  // Lost authenticator: remove a staff member's authenticator so they set up a new one at their next
  // sign-in. Sensitive, so the administrator's own session must have passed the authenticator code.
  if (b.action === "mfa_reset") {
    if (sessionAal(req) !== "aal2") return json({ error: "Sign in with your own authenticator code before resetting someone else's." }, 403);
    const id = String(b.staff_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ error: "Choose a staff member." }, 422);
    if (id === me.id) return json({ error: "You cannot reset your own authenticator here. Ask another administrator." }, 422);
    const { data: target } = await db.from("staff").select("id,full_name").eq("id", id).maybeSingle();
    if (!target) return json({ error: "Staff member not found." }, 404);
    const listed = await db.auth.admin.mfa.listFactors({ userId: id });
    if (listed.error) return json({ error: "The authenticator list could not be loaded. Please try again." }, 503);
    let removed = 0;
    for (const factor of listed.data?.factors ?? []) {
      const r = await db.auth.admin.mfa.deleteFactor({ userId: id, id: factor.id });
      if (r.error) return json({ error: "The authenticator could not be removed. Please try again." }, 503);
      removed++;
    }
    await audit("staff_two_factor_reset", id, `${target.full_name}: ${removed} authenticator(s) removed`);
    return json({ ok: true, removed });
  }
  return json({ error: "Unknown request." }, 400);
}));
