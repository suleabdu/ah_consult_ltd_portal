// Exam Portal for candidates (/exams). Candidates have no account: they sign in
// with their email address and Student Portal password (the student ID until they
// change it, migration 112), and this function then acts for them through
// service-role-only database functions (migration 075). Sign-in returns a signed
// pass, so the browser never keeps the password.
//
// JSON actions:  login {email,id} or {pass} · pass {} (signed-in student: their own pass) · start {pass or email,id,exam_id} · save {session,answers}
//                ready {email,id,exam_id,code,device} – is the start code right (migration 106) ·
//                submit {session,answers,auto,seq} · pictures {session} · proctor {session,kind,detail}
//                results {email,id} – public result check and result slip (migration 077)
//                add_candidates {exam_id, candidates:[{name,email,ref}]} – staff only (signed in).
//                  Each candidate is checked on email AND student ID (migration 081) and must be an
//                  admitted student of the exam's course (migration 112). Others are refused with the reason.
//                register_student {exam_id,name,email,phone,category,courses[],intake_id} – staff only.
//                  Creates (or reuses) the Student Hub account and a submitted application marked
//                  internal_registration for admission review (migration 087). No ID yet, so the
//                  account stays locked until admission issues one.
//                activate_students {} – staff who decide admissions. The issued student ID is the
//                  first Student Portal password (migration 102; a password the student chose is
//                  kept), and the new admission letters are prepared in the background.
// Multipart:     upload (fields: session, file) – the exam's required document.
//
// The session is a random secret returned by "start"; only its SHA-256 hash is
// stored. The deadline is enforced on the server; the browser timer is a guide.
import { admin, clientIp, json, safe, timingSafeEqual, userClient, userFrom } from "../_shared/lib.ts";
import { prepareIssuedDocuments } from "../_shared/documents.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;
const MAX_JSON = 512 * 1024;
// Exam centres and schools often put hundreds of candidates behind one public IP
// address, so the per-IP limit is generous; the per-email limit (20 per 15 minutes)
// is what stops ID guessing. Override with EXAM_LOGIN_IP_LIMIT (50-20000).
const envLimit = Number(Deno.env.get("EXAM_LOGIN_IP_LIMIT"));
const IP_LIMIT = Number.isInteger(envLimit) && envLimit >= 50 && envLimit <= 20000 ? envLimit : 1500;
const MAX_UPLOAD = 26 * 1024 * 1024;
const MIME: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", txt: "text/plain", zip: "application/zip", dwg: "application/acad",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
};
const MESSAGES: Record<string, [string, number]> = {
  EXAM_NOT_ALLOWED: ["Those details do not match a candidate for this exam.", 403],
  EXAM_NOT_ELIGIBLE: ["You cannot sit this exam now, because your student record or course has changed. Please contact the training office.", 403],
  EXAM_NOT_OPEN: ["This exam has not opened yet. Please come back at the opening time.", 409],
  EXAM_ANOTHER_IN_PROGRESS: ["You are already sitting another exam. Submit it (or let its time end) before you start this one.", 409],
  EXAM_CLOSED: ["This exam is closed.", 409],
  EXAM_NOT_ONLINE: ["This exam is not taken online. Your tutor will tell you where and when to sit it.", 409],
  EXAM_ALREADY_SUBMITTED: ["You have already submitted this exam.", 409],
  CHECKIN_REQUIRED: ["Ask the invigilator to check you in first. Then press Start again.", 409],
  CODE_REQUIRED: ["Enter the start code. The invigilator reads it out in the exam hall.", 409],
  CODE_WRONG: ["That start code is not right. Check it with the invigilator and try again.", 409],
  SESSION_ENDED: ["Your exam session has ended. Sign in again to see your status.", 409],
  TIME_UP: ["Time is up for this exam.", 409],
  DOCUMENT_REQUIRED: ["Upload the required document before you submit.", 400],
  ANSWERS_REQUIRED: ["Answer every required question (marked *) before you submit.", 400],
};

async function sha(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// No score leaves this function, published or not: marks are shown in the Student Portal, with the full result.
// The database sends none either (migration 104); this is the second lock.
// deno-lint-ignore no-explicit-any
function withoutScores(data: any): any {
  if (!data || typeof data !== "object") return data;
  // deno-lint-ignore no-explicit-any
  const strip = (x: any) => {
    if (!x || typeof x !== "object") return x;
    const y = { ...x }; delete y.score; delete y.final_score; delete y.percent; delete y.result; delete y.sections;
    delete y.max_score; delete y.graded_score; delete y.graded_max; delete y.graded_passed; delete y.feedback;
    if (Array.isArray(y.history)) y.history = y.history.map(strip);
    return y;
  };
  const out = strip(data);
  if (Array.isArray(data.exams)) out.exams = data.exams.map(strip);
  return out;
}
// The pass: who signed in and until when, signed with a key only this function can make. It holds no password.
const PASS_HOURS = 12, b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function passMark(part: string) {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey("raw", enc.encode("exam-pass|" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(part)))).map((x) => x.toString(16).padStart(2, "0")).join("");
}
async function makePass(email: string, ref: string) { const part = b64(encodeURIComponent(JSON.stringify([email, ref, Date.now() + PASS_HOURS * 3600e3]))); return part + "." + await passMark(part); }
async function readPass(pass: string): Promise<{ email: string; ref: string } | null> {
  const m = /^([A-Za-z0-9_-]{8,1500})\.([0-9a-f]{64})$/.exec(pass); if (!m || !timingSafeEqual(m[2], await passMark(m[1]))) return null;
  try { const [email, ref, until] = JSON.parse(decodeURIComponent(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")))); return until > Date.now() ? { email, ref } : null; } catch { return null; }
}
function seqOf(v: unknown): number | null { return typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null; }
// Pictures are private: the paper carries a link that works for 12 hours, and never the place where the picture is kept.
// deno-lint-ignore no-explicit-any
async function withPictures(db: any, paper: any): Promise<any> {
  // deno-lint-ignore no-explicit-any
  const qs: any[] = Array.isArray(paper?.questions) ? paper.questions : [], paths = [...new Set(qs.map((q) => q.image_path).filter(Boolean))];
  const links = paths.length ? await db.storage.from("exam-question-images").createSignedUrls(paths, 43200) : { data: [] };
  // deno-lint-ignore no-explicit-any
  const by = new Map((links.data || []).map((l: any) => [l.path, l.signedUrl]));
  return { ...paper, questions: qs.map(({ image_path, ...q }) => image_path ? { ...q, image_url: by.get(image_path) || "" } : q) };
}
function randomToken() { const b = new Uint8Array(32); crypto.getRandomValues(b); return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join(""); }
async function bounded(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length") || "0") > max || !req.body) throw Error("too large");
  const reader = req.body.getReader(), parts: Uint8Array[] = []; let total = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > max) { await reader.cancel(); throw Error("too large"); } parts.push(value); }
  const all = new Uint8Array(total); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return all;
}
// deno-lint-ignore no-explicit-any
function dbError(error: any) {
  const code = Object.keys(MESSAGES).find((k) => String(error?.message || "").includes(k));
  const [message, status] = code ? MESSAGES[code] : ["The exam service could not complete that request. Please try again.", 500];
  return json({ error: message, code: code || "ERROR" }, status);
}
function magicOk(ext: string, b: Uint8Array) {
  const zip = b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
  if (ext === "pdf") return b.length > 4 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-";
  if (["docx", "xlsx", "pptx", "zip"].includes(ext)) return zip;
  if (ext === "doc") return b.length > 7 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
  if (ext === "jpg" || ext === "jpeg") return b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === "png") return b.length > 7 && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => b[i] === n);
  if (ext === "dwg") return b.length > 5 && String.fromCharCode(...b.slice(0, 2)) === "AC";
  return ext === "txt";
}

Deno.serve(safe(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const db = admin();
  const ipHash = await sha("exam:" + clientIp(req));
  const type = (req.headers.get("content-type") || "").toLowerCase();

  // ---------------- document upload ----------------
  if (type.startsWith("multipart/form-data;")) {
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-upload:" + ipHash, p_max: 40, p_window_seconds: 3600 });
    if (limit.error) return json({ error: "Uploads are temporarily unavailable." }, 503);
    if (limit.data !== true) return json({ error: "Too many uploads. Please wait a few minutes." }, 429);
    let form: FormData;
    try { const bytes = await bounded(req, MAX_UPLOAD); form = await new Request("https://local.invalid", { method: "POST", headers: { "content-type": req.headers.get("content-type")! }, body: bytes as unknown as BodyInit }).formData(); }
    catch { return json({ error: "The file is too large or could not be read." }, 400); }
    const session = String(form.get("session") || ""), file = form.get("file");
    if (!/^[0-9a-f]{64}$/.test(session) || !(file instanceof File)) return json({ error: "Choose a file to upload." }, 400);
    const hash = await sha(session);
    const info = await db.rpc("portal_exam_session_upload", { p_session_hash: hash });
    if (info.error || !info.data) return dbError(info.error);
    const ext = (file.name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || "").toLowerCase();
    const allowed: string[] = info.data.allowed_file_types || [];
    if (!allowed.includes(ext) && !(ext === "jpeg" && allowed.includes("jpg"))) return json({ error: "That file type is not accepted. Allowed: " + allowed.join(", ").toUpperCase() + "." }, 400);
    if (!file.size || file.size > Number(info.data.max_file_mb) * 1024 * 1024) return json({ error: "The file must be smaller than " + info.data.max_file_mb + " MB." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!magicOk(ext, bytes)) return json({ error: "The file content does not match its type. Please upload a genuine ." + ext + " file." }, 400);
    const safeName = file.name.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "_").slice(-120);
    const path = info.data.exam_id + "/" + info.data.attempt_id + "/" + Date.now() + "-" + safeName;
    const up = await db.storage.from("exam-submissions").upload(path, bytes, { contentType: MIME[ext] || "application/octet-stream", upsert: false });
    if (up.error) return json({ error: "The file could not be stored. Please try again." }, 500);
    const saved = await db.rpc("portal_exam_set_document", { p_session_hash: hash, p_path: path, p_name: file.name.slice(0, 200), p_size: file.size });
    if (saved.error) { await db.storage.from("exam-submissions").remove([path]); return dbError(saved.error); }
    if (info.data.previous_path && info.data.previous_path !== path) await db.storage.from("exam-submissions").remove([info.data.previous_path]);
    return json(saved.data);
  }

  // ---------------- JSON actions ----------------
  let body: Record<string, unknown>;
  try { body = JSON.parse(new TextDecoder().decode(await bounded(req, MAX_JSON))); if (!body || typeof body !== "object" || Array.isArray(body)) throw Error(); }
  catch { return json({ error: "Invalid request." }, 400); }
  const action = String(body.action || "");

  if (action === "add_candidates") {
    const staff = await userFrom(req);
    if (!staff) return json({ error: "Please sign in again." }, 401);
    const examId = String(body.exam_id || "");
    const list = Array.isArray(body.candidates) ? body.candidates.slice(0, 201) : [];
    if (!UUID.test(examId) || !list.length) return json({ error: "Choose an exam and at least one candidate." }, 400);
    if (list.length > 200) return json({ error: "Add at most 200 candidates at a time." }, 400);
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-add:" + staff.id, p_max: 2000, p_window_seconds: 3600 });
    if (!limit.error && limit.data !== true) return json({ error: "Too many candidates added in the last hour. Please wait." }, 429);
    const me = userClient(req);
    const results: Record<string, unknown>[] = [];
    const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    for (const raw of list) {
      const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const name = clean(c.name, 160), email = clean(c.email, 254).toLowerCase(), ref = clean(c.ref, 64);
      const out: Record<string, unknown> = { name, email, ref };
      try {
        if (name.length < 2 || !EMAIL.test(email) || !ref) throw Error("Enter a full name, a valid email address and an ID.");
        const check = await me.rpc("portal_exam_candidate_precheck", { p_exam: examId, p_email: email, p_ref: ref });
        if (check.error) throw Error(check.error.message);
        // Only admitted students of the course sit an exam. The database refuses the rest too, whichever way they are added.
        if (check.data?.action === "refuse") { out.problem = check.data.problem; throw Error(check.data.message); }
        const ins = await me.from("portal_exam_candidates").insert({ exam_id: examId, full_name: name, email, candidate_ref: ref }).select("id,enrolment,student_id").single();
        if (ins.error) throw Error(/duplicate|unique/i.test(ins.error.message) ? "Already registered for this exam." : ins.error.message);
        Object.assign(out, { ok: true, enrolment: ins.data.enrolment, student_id: ins.data.student_id });
      } catch (e) {
        out.ok = false; out.error = String((e as Error).message || "Could not add this candidate.").replace(/^.*?ERROR:\s*/, "").slice(0, 240);
      }
      results.push(out);
    }
    return json({ results });
  }

  if (action === "register_student") {
    const staff = await userFrom(req);
    if (!staff) return json({ error: "Please sign in again." }, 401);
    const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    const examId = String(body.exam_id || ""), intake = String(body.intake_id || "");
    const name = clean(body.name, 160), email = clean(body.email, 254).toLowerCase(), phone = clean(body.phone, 30), category = clean(body.category, 80);
    const courses = (Array.isArray(body.courses) ? body.courses : []).map((c) => clean(c, 40)).filter(Boolean).slice(0, 20);
    if (!UUID.test(examId) || !UUID.test(intake)) return json({ error: "Choose the intake." }, 400);
    if (name.length < 2 || !EMAIL.test(email)) return json({ error: "Enter the student's full name and a valid email address." }, 400);
    if (!courses.length) return json({ error: "Choose at least one course." }, 400);
    const limit = await db.rpc("check_rate_limit", { p_key: "student-register:" + staff.id, p_max: 200, p_window_seconds: 3600 });
    if (!limit.error && limit.data !== true) return json({ error: "Too many registrations in the last hour. Please wait." }, 429);
    const me = userClient(req);
    const pre = await me.rpc("internal_registration_precheck", { p_exam: examId, p_email: email });
    if (pre.error) return json({ error: pre.error.message.replace(/^.*?ERROR:\s*/, "") }, 400);
    let uid: string | null = null, made = false;
    const found = await db.from("profiles").select("id").ilike("email", email).maybeSingle();
    if (found.data?.id) uid = found.data.id;
    else {
      const c = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name, created_from: "internal_registration" } });
      if (c.error || !c.data.user) return json({ error: "A Student Hub account could not be created for this email." }, 400);
      uid = c.data.user.id; made = true;
    }
    const reg = await db.rpc("internal_register_student", { p_actor: staff.id, p_exam: examId, p_user: uid, p_name: name, p_email: email,
      p_phone: phone || null, p_category: category || null, p_courses: courses, p_intake: intake });
    if (reg.error) { if (made && uid) await db.auth.admin.deleteUser(uid); return json({ error: reg.error.message.replace(/^.*?ERROR:\s*/, "") }, 400); }
    // No ID yet: this locks the new account. Admission issues the ID, which then becomes the password.
    if (made && uid) await db.rpc("student_set_temporary_password", { p_user: uid });
    return json({ ok: true, application_id: reg.data?.application_id, new_account: made });
  }

  if (action === "activate_students") {
    const staff = await userFrom(req);
    if (!staff) return json({ error: "Please sign in again." }, 401);
    const todo = await db.rpc("student_activation_claim", { p_actor: staff.id });
    if (todo.error) return json({ error: todo.error.message.replace(/^.*?ERROR:\s*/, "") }, 403);
    let activated = 0, kept = 0;
    for (const row of (todo.data || []) as { user_id: string; student_id: string }[]) {
      const u = await db.auth.admin.getUserById(row.user_id);
      if (u.error || !u.data.user) { await db.rpc("student_activation_done", { p_user: row.user_id, p_outcome: "account not found" }); continue; }
      if (u.data.user.last_sign_in_at) {
        // The person already uses their own password: keep it.
        await db.rpc("student_activation_done", { p_user: row.user_id, p_outcome: "kept existing password" }); kept++; continue;
      }
      // The issued student ID is the first password. The database never replaces one the student chose.
      const upd = await db.rpc("student_set_temporary_password", { p_user: row.user_id });
      await db.rpc("student_activation_done", { p_user: row.user_id, p_outcome: upd.error ? "failed: " + upd.error.message : "student ID set as first password" });
      if (!upd.error) activated++;
    }
    prepareIssuedDocuments(db);
    return json({ activated, kept });
  }

  if (action === "schedule") {
    // Public: what is open now and coming up. No personal data; rate limited per address.
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-schedule:ip:" + ipHash, p_max: 600, p_window_seconds: 900 });
    if (!limit.error && limit.data !== true) return json({ error: "Please wait a moment and refresh." }, 429);
    const r = await db.rpc("portal_exam_public_schedule");
    return r.error ? dbError(r.error) : json(r.data);
  }
  if (action === "results") {
    // Results are shown only inside the Student Portal, after the student signs in.
    return json({ error: "Results are available in the Student Portal. Sign in to the Student Portal to view and print your result.", portal: true }, 403);
  }
  if (action === "pass") {
    // A student already signed in to the Student Portal does not type anything again.
    const me = await userFrom(req), email = String(me?.email || "").trim().toLowerCase();
    if (!me || !email) return json({ error: "Please sign in again." }, 401);
    const mine = await db.from("portal_exam_candidates").select("candidate_ref,portal_exams!inner(status)").eq("email", email).in("portal_exams.status", ["published", "closed"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (mine.error || !mine.data) return json({ error: "You are not registered for an exam. Ask your tutor." }, 404);
    return json({ email, ref: mine.data.candidate_ref, pass: await makePass(email, mine.data.candidate_ref) });
  }
  if (action === "login" || action === "ready" || action === "start") {
    const held = body.pass ? await readPass(String(body.pass)) : null;
    if (body.pass && !held) return json({ error: "Please sign in again.", code: "SIGN_IN_AGAIN" }, 401);
    // The password is used exactly as typed.
    const email = held ? held.email : String(body.email || "").trim().toLowerCase(), secret = String(body.id || "");
    if (!held && (!EMAIL.test(email) || email.length > 254 || secret.trim().length < 2 || secret.length > 72)) return json({ error: "Enter your email address and password." }, 400);
    const limits = await Promise.all([
      db.rpc("check_rate_limit", { p_key: "exam-login:ip:" + ipHash, p_max: IP_LIMIT, p_window_seconds: 900 }),
      held ? { data: true, error: null } : db.rpc("check_rate_limit", { p_key: "exam-login:email:" + await sha(email), p_max: 20, p_window_seconds: 900 }),
    ]);
    if (limits.some((r) => r.error)) return json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);
    if (limits.some((r) => r.data !== true)) return json({ error: "Too many attempts. Please wait 15 minutes and try again." }, 429);
    let ref = held?.ref || "";
    if (!held) {
      const who = await db.rpc("portal_exam_credential", { p_email: email, p_secret: secret });
      if (who.error) return dbError(who.error);
      if (who.data?.needs) return json({ error: "You chose your own Student Portal password. Use that password here instead of your student ID.", code: "PASSWORD_NEEDED" }, 401);
      if (!who.data?.ref) return json({ error: "We could not find an exam for that email and password. Check them, or ask your tutor if you are registered." }, 401);
      ref = who.data.ref;
    }
    if (action === "login") {
      const r = await db.rpc("portal_exam_candidate_exams", { p_email: email, p_ref: ref });
      if (r.error) return dbError(r.error);
      if (!r.data) return json({ error: "You are not registered for an exam. Ask your tutor.", code: held ? "SIGN_IN_AGAIN" : undefined }, 401);
      return json({ ...withoutScores(r.data), pass: await makePass(email, ref) });
    }
    const examId = String(body.exam_id || "");
    if (!UUID.test(examId)) return json({ error: "Choose an exam." }, 400);
    // The start code, and which computer this is: a random number kept by the browser, stored only as a hash.
    const code = String(body.code || "").slice(0, 12) || null, device = /^[A-Za-z0-9-]{16,64}$/.test(String(body.device || "")) ? await sha("exam-device:" + body.device) : null;
    if (action === "ready") {
      const ok = await db.rpc("portal_exam_hall_ready", { p_email: email, p_ref: ref, p_exam: examId, p_code: code, p_device: device });
      return ok.error ? dbError(ok.error) : json({ ok: true });
    }
    const token = randomToken();
    const r = await db.rpc("portal_exam_start", { p_email: email, p_ref: ref, p_exam: examId, p_session_hash: await sha(token), p_ip_hash: ipHash, p_user_agent: (req.headers.get("user-agent") || "").slice(0, 300), p_code: code, p_device: device });
    if (r.error) return dbError(r.error);
    return json({ ...await withPictures(db, r.data), session: token });
  }

  const session = String(body.session || "");
  if (!/^[0-9a-f]{64}$/.test(session)) return json({ error: "Your exam session has ended. Sign in again.", code: "SESSION_ENDED" }, 409);
  const hash = await sha(session);
  if (action === "save") {
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-save:" + hash.slice(0, 32), p_max: 600, p_window_seconds: 3600 });
    if (!limit.error && limit.data !== true) return json({ error: "Saving too often. Your answers will be saved shortly." }, 429);
    const seq = seqOf(body.seq);
    const r = await db.rpc("portal_exam_save", { p_session_hash: hash, p_answers: body.answers ?? {}, p_seq: seq, p_state: body.state && typeof body.state === "object" ? body.state : null });
    return r.error ? dbError(r.error) : json(r.data);
  }
  if (action === "pictures") {
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-pictures:" + hash.slice(0, 32), p_max: 60, p_window_seconds: 3600 });
    if (!limit.error && limit.data !== true) return json({ error: "Please wait a moment and try again." }, 429);
    const at = await db.from("portal_exam_attempts").select("id").eq("session_hash", hash).eq("status", "in_progress").maybeSingle();
    if (at.error || !at.data) return dbError({ message: "SESSION_ENDED" });
    const paper = await db.rpc("portal_exam_paper", { p_attempt: at.data.id });
    if (paper.error) return dbError(paper.error);
    // deno-lint-ignore no-explicit-any
    return json({ pictures: Object.fromEntries((await withPictures(db, paper.data)).questions.filter((q: any) => q.image_url).map((q: any) => [q.id, q.image_url])) });
  }
  if (action === "proctor") {
    const kind = String(body.kind || "");
    if (!/^[a-z_]{3,24}$/.test(kind)) return json({ error: "Invalid event." }, 400);
    const limit = await db.rpc("check_rate_limit", { p_key: "exam-proctor:" + hash.slice(0, 32), p_max: 120, p_window_seconds: 3600 });
    if (!limit.error && limit.data !== true) return json({ error: "Too many events." }, 429);
    const detail = body.detail && typeof body.detail === "object" && !Array.isArray(body.detail) ? body.detail : {};
    const eventId = typeof body.event_id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.event_id) ? body.event_id : null;
    const r = await db.rpc("portal_exam_proctor", { p_session_hash: hash, p_kind: kind, p_detail: detail, p_event_id: eventId });
    return r.error ? dbError(r.error) : json(r.data);
  }
  if (action === "submit") {
    const r = await db.rpc("portal_exam_submit", { p_session_hash: hash, p_answers: body.answers ?? null, p_auto: body.auto === true, p_seq: seqOf(body.seq) });
    // The clock already ended this attempt while the candidate's connection was down: their last answers may still count.
    if (r.error && body.auto === true && body.answers && seqOf(body.seq) && String(r.error.message).includes("SESSION_ENDED")) {
      const late = await db.rpc("portal_exam_late", { p_session_hash: hash, p_answers: body.answers, p_seq: seqOf(body.seq) });
      if (!late.error) return json(late.data);
    }
    return r.error ? dbError(r.error) : json(withoutScores(r.data));
  }
  return json({ error: "Unknown action." }, 400);
}));
