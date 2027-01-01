// Sends the sign-in service's emails (forgotten password, staff invitation) through the sender saved in Settings.
// Called by Supabase Auth ("Send Email" hook), never by a browser: every request must carry a valid signature.
import { admin, json } from "../_shared/lib.ts";
import { loadLook, loadSender, openMailer } from "../_shared/mailer.ts";
import { authLetter, firstName, isEmail, mailProblem, signedBy } from "../_shared/mail-text.ts";

const refuse = (message: string, status: number) => json({ error: { http_code: status, message } }, status);
Deno.serve(async (req) => {
  if (req.method !== "POST") return refuse("POST required", 405);
  const body = await req.text();
  if (!await signedBy(Deno.env.get("AUTH_EMAIL_HOOK_SECRET") ?? "", req.headers, body)) return refuse("Unauthorized.", 401);
  const db = admin(); let mailer: Awaited<ReturnType<typeof openMailer>> | null = null;
  try {
    const d = JSON.parse(body), to = String(d?.user?.email ?? ""), [sender, look] = await Promise.all([loadSender(db), loadLook(db)]);
    const mail = authLetter(Deno.env.get("SUPABASE_URL") ?? "", d?.email_data ?? {}, look, firstName(d?.user?.user_metadata?.full_name));
    if (!mail || !isEmail(to)) return refuse("This email is not supported.", 422);
    if (!sender) return refuse("Email is not set up yet. Please contact the office.", 503);
    mailer = await openMailer(sender, 4000); // the sign-in service waits five seconds
    await mailer.send({ to, ...mail });
    return json({});
  } catch (e) {
    const p = mailProblem(e); console.error("auth email", p.message);
    // A slow answer here does not stop the other emails; a refused password does.
    if (/sign-in/.test(p.message)) await db.rpc("email_sender_result", { p_error: p.message });
    return refuse("The email could not be sent. Try again later or contact the office.", 503);
  } finally { mailer?.close(); }
});
