/* WhatsApp-specific helpers. Keep provider credentials and policy decisions in
   Edge Functions; this module only normalizes public contact values/payloads. */
export function normalizeNigerianWhatsApp(raw: unknown): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (/^0[789][01]\d{8}$/.test(digits)) return "+234" + digits.slice(1);
  if (/^234[789][01]\d{8}$/.test(digits)) return "+" + digits;
  return null;
}

// Staff/applicant forms currently collect Nigerian numbers, but delivery and
// webhook processing also accept an already-canonical international E.164
// value. This avoids silently corrupting a valid stored number in a campaign.
export function normalizeWhatsAppE164(raw: unknown): string | null {
  const value = String(raw ?? "").trim().replace(/[\s().-]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(value)) return value;
  return normalizeNigerianWhatsApp(value);
}

export function metaRecipient(raw: unknown): string | null {
  const normalized = normalizeWhatsAppE164(raw);
  return normalized ? normalized.slice(1) : null;
}

export function maskPhone(raw: unknown): string {
  const normalized = normalizeWhatsAppE164(raw);
  return normalized ? `${normalized.slice(0, 5)}••••${normalized.slice(-3)}` : "Unavailable";
}

export function normalizeTemplateName(raw: unknown): string | null {
  const value = String(raw ?? "").trim();
  return /^[a-z0-9_]{1,512}$/.test(value) ? value : null;
}

export function normalizeTemplateLanguage(raw: unknown): string | null {
  const value = String(raw ?? "").trim();
  return /^[a-z]{2,3}(_[A-Z]{2,3})?$/.test(value) ? value : null;
}

/** The version of Meta's service that the portal is written for. */
export const META_VERSION = "v26.0";

export type Template = { name: string; language: string; text: string; vars: string[]; named: boolean; status: string; ok: boolean; why: string };
/** Meta's list of templates as the page needs it. Only words in the body can be filled in here, so others cannot be chosen. */
export function readTemplates(rows: any): Template[] {
  return (Array.isArray(rows) ? rows : []).flatMap((t: any) => {
    const name = normalizeTemplateName(t?.name), language = normalizeTemplateLanguage(t?.language); if (!name || !language) return [];
    const parts: any[] = Array.isArray(t.components) ? t.components : [], part = (k: string) => parts.find((c) => String(c?.type).toUpperCase() === k);
    const text = String(part("BODY")?.text ?? ""), head = part("HEADER"), buttons: any[] = part("BUTTONS")?.buttons ?? [], status = String(t.status ?? "").toUpperCase();
    const vars = [...new Set([...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))], named = vars.some((v) => !/^\d+$/.test(v));
    if (!named) vars.sort((a, b) => Number(a) - Number(b));
    const why = status !== "APPROVED" ? (status === "REJECTED" ? "Meta rejected it" : status === "PENDING" ? "Meta has not approved it yet" : "It is not approved")
      : String(t.category).toUpperCase() === "AUTHENTICATION" ? "It is for sign-in codes"
      : head && (String(head.format ?? "TEXT").toUpperCase() !== "TEXT" || /\{\{/.test(String(head.text ?? ""))) ? "Its heading has a picture, a file or a blank to fill"
      : !text || parts.some((c) => !["HEADER", "BODY", "FOOTER", "BUTTONS"].includes(String(c?.type).toUpperCase())) ? "It is a kind that the portal cannot send"
      : buttons.some((b) => /\{\{/.test(String(b?.url ?? "")) || !["URL", "QUICK_REPLY", "PHONE_NUMBER"].includes(String(b?.type).toUpperCase())) ? "Its button needs its own details" : "";
    return [{ name, language, text, vars, named, status, ok: !why, why }];
  });
}
/** Fills the blanks for one person. {name} becomes the person's first name. */
export function fillTemplate(t: Template, values: unknown, person: string): { text: string; params: { type: "text"; text: string; parameter_name?: string }[] } | null {
  const given = (values && typeof values === "object" ? values : {}) as Record<string, unknown>, first = person.trim().split(/\s+/)[0] || "there";
  const params = t.vars.map((v) => ({ type: "text" as const, text: String(Object.hasOwn(given, v) ? given[v] : "").replace(/\{name\}/gi, () => first).replace(/\s+/g, " ").trim().slice(0, 600), ...(t.named ? { parameter_name: v } : {}) }));
  if (params.some((x) => !x.text)) return null;
  return { params, text: t.text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, v) => params[t.vars.indexOf(v)].text) };
}

/** What went wrong at Meta, in plain words. "final" means that trying again cannot help. */
export function metaProblem(status: number, error: any): { final: boolean; message: string } {
  const code = Number(error?.code ?? 0), text = String(error?.error_data?.details || error?.message || "");
  if (/appsecret_proof/i.test(text)) return { final: true, message: "The app secret does not belong to this access token. Copy it again from App settings, Basic." };
  const known: Record<number, string> = {
    190: "Meta refused the access token. It is wrong or has expired. Create a permanent one for a system user.",
    3: "The access token may not use WhatsApp. Create one with both WhatsApp permissions.", 10: "The access token may not use this WhatsApp account. Create one with both WhatsApp permissions.", 200: "The access token may not use this WhatsApp account. Create one with both WhatsApp permissions.",
    131030: "This is a test number from Meta. It only sends to numbers that you added to its list in Meta.",
    131026: "The message could not be delivered. The person may not use WhatsApp on this number.",
    131042: "Meta could not charge for the message. Add a payment method to the WhatsApp account in Meta.",
    131031: "Meta has locked this WhatsApp account. Check it in Meta Business Suite.", 368: "Meta has blocked this WhatsApp account for now. Check it in Meta Business Suite.",
    131047: "More than 24 hours have passed since the person wrote. Send an approved template instead.",
    131049: "Meta did not deliver it, to limit how many such messages a person gets. Try again another day.",
    132000: "The template has a different number of blanks now. Choose it again.", 132001: "Meta has no approved template with this name and language.", 132015: "Meta has paused this template because of its quality.", 132016: "Meta has turned this template off because of its quality.",
    133010: "This phone number is not registered yet. Finish adding it in WhatsApp Manager.",
  };
  if (known[code]) return { final: code !== 131049, message: known[code] };
  if ([4, 80007, 130429, 131048, 131056].includes(code) || status === 429) return { final: false, message: "Meta asks for a pause between messages. The portal tries again by itself." };
  if (status >= 500 || !status) return { final: false, message: "Meta did not answer. Try again in a few minutes." };
  return { final: code === 100 || code === 131008 || code === 131009, message: "Meta refused this" + (code ? " (" + code + ")" : "") + (text ? ": " + text.replace(/[\s<>]+/g, " ").slice(0, 180) : ".") };
}
/** One request to Meta. The token is only ever in the header. */
export async function meta(token: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(`https://graph.facebook.com/${META_VERSION}/${path}`, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) }).catch(() => null);
  const data = r ? await r.json().catch(() => ({})) : {};
  if (!r?.ok) { const p = metaProblem(r?.status ?? 0, data?.error); throw Object.assign(new Error(p.message), { final: p.final, code: data?.error?.code ?? null }); }
  return data;
}
/** The message for Meta: an approved template, with its blanks filled. */
export const templatePayload = (to: string, name: string, language: string, params: unknown) => ({ messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: language }, ...(Array.isArray(params) && params.length ? { components: [{ type: "body", parameters: params }] } : {}) } });
