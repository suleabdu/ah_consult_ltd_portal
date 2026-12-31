// Permanent deletion (Administrator only). Removes the record AND its files, and writes an audit entry.
import { admin, json, safe, userFrom } from "../_shared/lib.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
Deno.serve(safe(async (req) => {
  const user = await userFrom(req); if (!user) return json({ error: "Please sign in again." }, 401);
  const db = admin();
  const { data: me } = await db.from("staff").select("id,full_name,role,status").eq("id", user.id).maybeSingle();
  if (!me || me.status !== "approved" || me.role !== "administrator") return json({ error: "Only administrators can permanently delete records." }, 403);
  const { kind, id, confirm, reason, deleteAccount } = await req.json();
  const why = String(reason ?? "").trim();
  if (why.length < (kind === "application" ? 10 : 5)) return json({ error: "Please provide a detailed reason; application deletion requires at least 10 characters." }, 422);

  if (kind === "files") {
    // Photos of applications cleared by a record-keeping rule (migration 098): storage first, then the queue entry.
    const { data: waiting, error } = await db.from("file_cleanup_queue").select("id,bucket,path").order("id").limit(200);
    if (error) return json({ error: "The list of files could not be read. Please try again." }, 500);
    // Receipts of cleared test payments (migration 111). A PDF that a document still points to is never removed.
    const pdfs = (waiting ?? []).filter((x: { bucket: string }) => x.bucket === "issued-documents");
    let receipts = 0;
    if (pdfs.length) {
      const paths = pdfs.map((x: { path: string }) => x.path);
      const [a, b] = await Promise.all([db.from("student_documents").select("metadata").in("metadata->>pdf_path", paths), db.from("document_style_reprints").select("pdf_path").in("pdf_path", paths)]);
      if (a.error || b.error) return json({ error: "The files could not be checked. Nothing was removed." }, 500);
      const keep = new Set([...(a.data ?? []).map((x: { metadata: { pdf_path?: string } }) => x.metadata?.pdf_path), ...(b.data ?? []).map((x: { pdf_path: string }) => x.pdf_path)]);
      const gone = paths.filter((p: string) => !keep.has(p));
      if (gone.length) { const { error: pdfError } = await db.storage.from("issued-documents").remove(gone); if (pdfError) return json({ error: "The receipts could not be removed. Please try again." }, 502); }
      await db.from("file_cleanup_queue").delete().in("id", pdfs.map((x: { id: number }) => x.id));
      receipts = gone.length;
    }
    // Proofs sent with a request to change a student's details (migration 128). One that still waits for a decision is never removed.
    const proofs = (waiting ?? []).filter((x: { bucket: string }) => x.bucket === "profile-proofs");
    if (proofs.length) {
      const { data: open, error: openError } = await db.from("profile_changes").select("proof_path").eq("status", "pending").in("proof_path", proofs.map((x: { path: string }) => x.path));
      if (openError) return json({ error: "The files could not be checked. Nothing was removed." }, 500);
      const keep = new Set((open ?? []).map((x: { proof_path: string }) => x.proof_path)), gone = proofs.filter((x: { path: string }) => !keep.has(x.path));
      if (gone.length) { const { error: proofError } = await db.storage.from("profile-proofs").remove(gone.map((x: { path: string }) => x.path)); if (proofError) return json({ error: "The proofs could not be removed. Please try again." }, 502); }
      if (gone.length) await db.from("file_cleanup_queue").delete().in("id", gone.map((x: { id: number }) => x.id));
    }
    const list = (waiting ?? []).filter((x: { bucket: string }) => x.bucket === "passports");
    if (!list.length) return json({ ok: true, removed: 0, receipts });
    // Never remove a photo that an application still uses.
    const { data: used, error: usedError } = await db.from("applications").select("passport_path").in("passport_path", list.map((x: { path: string }) => x.path));
    if (usedError) return json({ error: "The files could not be checked. Nothing was removed." }, 500);
    const keep = new Set((used ?? []).map((x: { passport_path: string }) => x.passport_path)), gone = list.filter((x: { path: string }) => !keep.has(x.path));
    if (gone.length) { const { error: fileError } = await db.storage.from("passports").remove(gone.map((x: { path: string }) => x.path)); if (fileError) return json({ error: "The photos could not be removed. Please try again." }, 502); }
    await db.from("file_cleanup_queue").delete().in("id", list.map((x: { id: number }) => x.id));
    return json({ ok: true, removed: gone.length, receipts });
  }

  if (kind === "application") {
    // The database RPC implements transaction-scoped verification, dependent row deletion,
    // and audit. This function only cleans up the passport after commit.
    // Admitted or formally issued academic records are protected. Non-admitted records can be removed with retained financial evidence.
    const scoped = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: result, error } = await scoped.rpc("admin_delete_nonadmitted", {
      p_application: id, p_confirm: String(confirm ?? ""), p_reason: why,
    });
    if (error) {
      console.warn("Non-admitted deletion rejected", error.code, error.message);
      if (error.code === "23514") return json({ error: "This application is currently admitted. Change the admission decision through an authorized review before attempting deletion." }, 409);
      if (error.code === "23503") return json({ error: "A retained dependent record still references this application. Deletion was rolled back; review the constraint name in Edge Function logs." }, 409);
      if (["22023", "42501"].includes(error.code))
        return json({ error: error.message }, 422);
      if (error.code === "PGRST202")
        return json({ error: "Database update 031 is missing. Apply the migration before deleting non-admitted applications." }, 503);
      return json({ error: "The database could not safely remove this application. No changes were committed. Review the database logs before retrying." }, 409);
    }
    let passportCleanupPending = false;
    if (result?.passport_path) {
      const { error: fileError } = await db.storage.from("passports").remove([result.passport_path]);
      if (fileError) { passportCleanupPending = true; console.error("Post-delete passport cleanup is pending", fileError.message); }
    }
    // Never automatically delete the authentication account: it may own other records.
    return json({ ok: true, reference: result?.reference, passportCleanupPending,
      message: passportCleanupPending ? "The application was deleted. Its passport file still needs administrator cleanup." : "The non-admitted application was deleted." });
  }

  if (kind === "staff") {
    const { data: s } = await db.from("staff").select("*").eq("id", id).maybeSingle();
    if (!s) return json({ error: "Staff member not found (they may already be deleted)." }, 404);
    if (s.id === me.id) return json({ error: "You cannot delete your own account." }, 422);
    if (String(confirm ?? "").trim().toLowerCase() !== String(s.email).toLowerCase()) return json({ error: `Confirmation does not match. Type exactly: ${s.email}` }, 422);
    if (s.role === "administrator" && s.status === "approved") {
      const { count } = await db.from("staff").select("id", { count: "exact", head: true }).eq("role", "administrator").eq("status", "approved").neq("id", id);
      if ((count ?? 0) === 0) return json({ error: "You cannot delete the last approved administrator." }, 422);
    }
    await db.from("audit_log").insert({ actor: me.id, actor_name: me.full_name, action: "staff_deleted", target: s.full_name, note: `${why} | ${s.email} | ${s.role}` });
    const { error } = await db.auth.admin.deleteUser(id);   // staff row is removed by cascade
    if (error) return json({ error: "Could not delete the account." }, 500);
    return json({ ok: true });
  }
  return json({ error: "Unknown request." }, 400);
}));
