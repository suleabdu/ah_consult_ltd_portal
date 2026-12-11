// AI field suggestions for the "Suggest" buttons shown beside form fields.
// The browser sends the page context and the fields to fill; this function calls
// the AI provider the super administrator configured (key read from Vault with
// the service role) and returns only values that pass strict per-field checks.
// Signed-out visitors may use it only when the administrator allows it.
import { admin, clientIp, json, safe, userFrom } from "../_shared/lib.ts";
import { buildProviderRequest, checkedValues, extractReply, parseJsonObject, parseSuggestRequest, providerErrorMessage, systemPrompt, userMessage } from "../_shared/ai_suggest.ts";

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

Deno.serve(safe(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let parsed;
  try { parsed = parseSuggestRequest(await readBody(req)); } catch { parsed = null; }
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
  let res: Response;
  try { res = await fetch(request.url, { method: "POST", headers: request.headers, body: JSON.stringify(request.body), signal: AbortSignal.timeout(45000) }); }
  catch { return json({ error: "Could not reach the AI service. Please try again." }, 502); }
  if (!res.ok) return json({ error: providerErrorMessage(res.status) }, 502);
  const text = extractReply(cfg.provider, await res.json().catch(() => null));
  const values = checkedValues(parsed, parseJsonObject(text));
  if (!Object.keys(values).length) return json({ error: "No suitable suggestion was found for this field. Add a little more detail to the form and try again." }, 422);
  return json({ values, notice: "AI suggestion. Check it before you save." });
}));
