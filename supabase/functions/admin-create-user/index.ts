// Super administrators create accounts directly, with a password they set,
// in addition to self-registration and staff invitations.
//   kind "staff":   approved staff record with the chosen role (tutor, finance, ...).
//   kind "student": a Student Hub account (profile only) that can sign in and apply.
// The password is never logged, stored outside Supabase Auth, or returned.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { admin, json, safe, userFrom } from "../_shared/lib.ts";
import { normalizeNigerianWhatsApp } from "../_shared/whatsapp.ts";

export function passwordProblem(pw: string, email: string): string | null {
  if (pw.length < 10) return "Use a password of at least 10 characters.";
  if (pw.length > 72) return "Use a password of 72 characters or fewer.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use a password with both letters and numbers.";
  const local = email.split("@")[0];
  if (local.length >= 4 && pw.toLowerCase().includes(local.toLowerCase())) return "The password must not contain the email address.";
  if (/^(password|qwerty|12345|letmein|welcome)/i.test(pw)) return "Choose a less common password.";
  return null;
}

Deno.serve(safe(async (req) => {
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const actor = await userFrom(req);
  if (!actor) return json({ error: "Please sign in again." }, 401);
  const actorDb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const superAdmin = await actorDb.rpc("is_admin");
  if (superAdmin.error) return json({ error: "Permissions could not be verified." }, 503);
  if (superAdmin.data !== true) return json({ error: "Only the super administrator can create accounts." }, 403);

  const body = await req.json().catch(() => ({}));
  const kind = body.kind === "student" ? "student" : body.kind === "staff" ? "staff" : "";
  const name = String(body.fullName ?? "").trim().replace(/\s+/g, " ");
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const role = String(body.role ?? "").trim();
  const phoneRaw = String(body.phone ?? "").trim();
  const phone = phoneRaw ? normalizeNigerianWhatsApp(phoneRaw) : null;
  const mustChange = body.mustChangePassword !== false;
  if (!kind) return json({ error: "Choose a staff or student account." }, 422);
  if (name.length < 3 || name.length > 160) return json({ error: "Enter a full name of 3–160 characters." }, 422);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "Enter a valid email address." }, 422);
  if (phoneRaw && !phone) return json({ error: "Enter a valid Nigerian phone number, or leave it empty." }, 422);
  const problem = passwordProblem(password, email);
  if (problem) return json({ error: problem }, 422);

  const db = admin();
  let roleName = "";
  if (kind === "staff") {
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(role)) return json({ error: "Select a valid role." }, 422);
    const r = await db.from("staff_roles").select("name").eq("code", role).maybeSingle();
    if (r.error || !r.data) return json({ error: "That role does not exist." }, 422);
    roleName = r.data.name;
  }
  const limits = await Promise.all([
    db.rpc("check_rate_limit", { p_key: "admin-create-user:" + actor.id, p_max: 60, p_window_seconds: 3600 }),
    db.rpc("check_rate_limit", { p_key: "admin-create-user:all", p_max: 200, p_window_seconds: 3600 }),
  ]);
  if (limits.some((r) => r.error)) return json({ error: "Account creation is temporarily unavailable." }, 503);
  if (limits.some((r) => r.data !== true)) return json({ error: "Account creation limit reached. Try again later." }, 429);

  const created = await db.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: name, phone: phone || undefined, must_change_password: mustChange, created_by_admin: true },
  });
  if (created.error || !created.data.user) {
    const taken = /already|registered|exists/i.test(created.error?.message || "");
    return json({ error: taken ? "An account with this email already exists." : "The account could not be created." }, taken ? 409 : 500);
  }
  const user = created.data.user;
  if (kind === "staff") {
    const ins = await db.from("staff").insert({
      id: user.id, full_name: name, email, phone, whatsapp_e164: phone,
      whatsapp_opt_in_at: null, whatsapp_opt_in_source: null, position: roleName, role, status: "approved",
    });
    if (ins.error) {
      console.error("admin-create-user staff record failed", user.id, ins.error.code || "unknown");
      return json({ error: "The sign-in account was created, but its staff record was not saved. Approve it from Pending staff or contact support." }, 500);
    }
  } else {
    await db.from("profiles").upsert({ id: user.id, full_name: name, phone, email }, { onConflict: "id" });
  }
  await db.from("audit_log").insert({
    actor: actor.id, actor_name: "Super administrator", action: "account_created_by_admin", target: user.id,
    note: (kind === "staff" ? "Staff account; role: " + role : "Student Hub account") + (mustChange ? "; password change required at first sign-in" : ""),
  });
  return json({ ok: true, id: user.id, kind, message: kind === "staff" ? "Staff account created and approved." : "Student account created." }, 201);
}));
