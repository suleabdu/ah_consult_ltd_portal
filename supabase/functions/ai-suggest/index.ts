// AI field suggestions for the "Suggest" buttons shown beside form fields.
// The browser sends the page context and the fields to fill; this function calls
// the AI provider the super administrator configured (key read from Vault with
// the service role) and returns only values that pass strict per-field checks.
// Signed-out visitors may use it only when the administrator allows it.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { admin, clientIp, json, safe, userFrom } from "../_shared/lib.ts";
import { buildProviderRequest, checkedValues, extractReply, parseJsonObject, parseSuggestRequest, providerErrorCode, providerErrorMessage, retryableProviderError, systemPrompt, userMessage } from "../_shared/ai_suggest.ts";

const MAX_BODY = 96 * 1024;

async function readBody(req: Request): Promise<unknown> {
  if (Number(req.headers.get("content-length") || "0") > MAX_BODY || !req.body) throw Error("invalid request");
  const reader = req.body.getReader(), parts: Uint8Array[] = []; let total = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > MAX_BODY) { await reader.cancel(); throw Error("invalid request"); } parts.push(value); }
  const bytes = new Uint8Array(total); let offset = 0; for (const p of parts) { bytes.set(p, offset); offset += p.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function sha(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// One call to the provider, retried once after a short pause when the provider
// reports a temporary rate limit or overload (never for missing credit).
async function callProvider(request: { url: string; headers: Record<string, string>; body: unknown }) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(request.body), signal: AbortSignal.timeout(45000) });
    if (res.ok) return { res, code: "" };
    const code = providerErrorCode(await res.json().catch(() => null));
    if (attempt === 0 && retryableProviderError(res.status, code)) {
      const after = Number(res.headers.get("retry-after"));
      await new Promise((r) => setTimeout(r, Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 1500, 4000)));
      continue;
    }
    // Logged for the administrator: status and provider code only, never the key or form data.
    console.error(JSON.stringify({ event: "ai_provider_error", status: res.status, code: code || "unknown" }));
    return { res, code };
  }
}

// Super administrator only: a tiny request that checks the saved provider, model and key.
async function connectionTest(req: Request) {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false, autoRefreshToken: false } });
  const isAdmin = await sb.rpc("is_admin");
  if (isAdmin.error || isAdmin.data !== true) return json({ error: "Only the super administrator can test the AI connection." }, 403);
  const actor = await userFrom(req).catch(() => null);
  const limit = await admin().rpc("check_rate_limit", { p_key: "ai-suggest:test:" + (actor?.id || "admin"), p_max: 20, p_window_seconds: 3600 });
  if (!limit.error && limit.data !== true) return json({ ok: false, message: "Too many connection tests. Try again in an hour." });
  const runtime = await admin().rpc("ai_assist_runtime");
  const cfg = runtime?.data;
  if (runtime?.error || !cfg || !cfg.provider || !cfg.model || !cfg.api_key) return json({ ok: false, message: "Save a provider, model and API key first." });
  let request;
  try { request = buildProviderRequest(cfg, 'Reply with the JSON object {"ok":true}.', "Connection test. Reply in json."); }
  catch { return json({ ok: false, message: "The AI settings are incomplete." }); }
  let out;
  try { out = await callProvider(request); } catch { return json({ ok: false, message: "Could not reach the AI service from Supabase. Check the base URL or try again." }); }
  if (out.res.ok) return json({ ok: true, message: "Connected: " + cfg.provider + " · " + cfg.model + " answered successfully." });
  return json({ ok: false, status: out.res.status, code: out.code || null, message: providerErrorMessage(out.res.status, out.code) });
}

Deno.serve(safe(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let raw: unknown = null;
  try { raw = await readBody(req); } catch { raw = null; }
  if (raw && typeof raw === "object" && (raw as { action?: unknown }).action === "test") return connectionTest(req);
  let parsed;
  try { parsed = parseSuggestRequest(raw); } catch { parsed = null; }
  if (!parsed) return json({ error: "This form cannot be sent for suggestions." }, 400);

  const db = admin();
  const runtime = await db.rpc("ai_assist_runtime");
  const cfg = runtime?.data;
  if (runtime?.error || !cfg || cfg.enabled !== true || !cfg.provider || !cfg.model || !cfg.api_key)
    return json({ error: "AI suggestions are not set up yet. A super administrator can turn them on in Communications & AI settings." }, 503);

  const user = (req.headers.get("Authorization") || "").startsWith("Bearer ") ? await userFrom(req).catch(() => null) : null;
  if (!user && cfg.allow_public !== true) return json({ error: "Please sign in to use AI suggestions." }, 401);
  const ip = clientIp(req);
  const who = user ? "user:" + user.id : "ip:" + await sha(ip);
  const limits = await Promise.all([
    db.rpc("check_rate_limit", { p_key: "ai-suggest:" + who, p_max: user ? Number(cfg.user_hourly_limit) || 60 : 15, p_window_seconds: 3600 }),
    db.rpc("check_rate_limit", { p_key: "ai-suggest:burst:" + who, p_max: 12, p_window_seconds: 60 }),
  ]);
  if (limits.some((r) => r.error)) return json({ error: "AI suggestions are temporarily unavailable." }, 503);
  if (limits.some((r) => r.data !== true)) return json({ error: "You have reached the suggestion limit for now. Please try again shortly." }, 429);
  const counted = await db.rpc("ai_assist_count", { p_signed_out: !user });
  if (counted.error) return json({ error: "AI suggestions are temporarily unavailable." }, 503);
  if (counted.data !== true) return json({ error: "Today's AI suggestion limit has been reached. Please try again tomorrow." }, 429);

  let request;
  try { request = buildProviderRequest(cfg, systemPrompt(new Date().toISOString().slice(0, 10), cfg.guidance), userMessage(parsed)); }
  catch { return json({ error: "The AI settings are incomplete. A super administrator should check them." }, 503); }
  let out;
  try { out = await callProvider(request); }
  catch { return json({ error: "Could not reach the AI service. Please try again." }, 502); }
  const res = out.res;
  if (!res.ok) return json({ error: providerErrorMessage(res.status, out.code), code: out.code || undefined }, 502);
  const text = extractReply(cfg.provider, await res.json().catch(() => null));
  const values = checkedValues(parsed, parseJsonObject(text));
  if (!Object.keys(values).length) return json({ error: "No suitable suggestion was found for this field. Add a little more detail to the form and try again." }, 422);
  return json({ values, notice: "AI suggestion. Check it before you save." });
}));
