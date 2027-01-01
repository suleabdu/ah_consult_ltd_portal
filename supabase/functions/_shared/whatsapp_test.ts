import { fillTemplate, metaProblem, normalizeTemplateLanguage, readTemplates, templatePayload } from "./whatsapp.ts";
const eq = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const body = (text: string) => ({ type: "BODY", text }), t = (o: any) => readTemplates([{ name: "welcome", language: "en", status: "APPROVED", category: "UTILITY", components: [body("Hello {{1}}, class starts {{2}}.")], ...o }])[0];
Deno.test("short language codes are templates too", () => { for (const s of ["en", "en_US", "fil", "zh_HKG"]) eq(normalizeTemplateLanguage(s), s); for (const s of ["EN", "english", "en-US", ""]) eq(normalizeTemplateLanguage(s), null, s); });
Deno.test("only templates that can really be sent may be chosen", () => {
  eq([t({}).ok, t({}).vars], [true, ["1", "2"]]); eq(t({ status: "PENDING" }).why, "Meta has not approved it yet"); eq(t({ status: "REJECTED" }).ok, false); eq(t({ category: "AUTHENTICATION" }).ok, false);
  eq(t({ components: [body("Hi"), { type: "HEADER", format: "IMAGE" }] }).ok, false); eq(t({ components: [body("Hi"), { type: "HEADER", format: "TEXT", text: "News" }, { type: "FOOTER", text: "x" }] }).ok, true);
  eq(t({ components: [body("Hi"), { type: "BUTTONS", buttons: [{ type: "URL", url: "https://x.test/{{1}}" }] }] }).ok, false); eq(t({ components: [body("Hi"), { type: "BUTTONS", buttons: [{ type: "URL", url: "https://x.test" }] }] }).ok, true); eq(readTemplates(null), []);
});
Deno.test("blanks are filled for each person", () => {
  eq(fillTemplate(t({}), { 1: "{name}", 2: "on\n Monday" }, "Ada Obi"), { params: [{ type: "text", text: "Ada" }, { type: "text", text: "on Monday" }], text: "Hello Ada, class starts on Monday." });
  eq(fillTemplate(t({}), { 1: "x" }, "Ada"), null); const n = t({ components: [body("Hi {{first_name}}")] }); eq(n.named, true); eq(fillTemplate(n, { first_name: "{name}" }, "Ada")!.params, [{ type: "text", text: "Ada", parameter_name: "first_name" }]);
  eq(templatePayload("234", "hello_world", "en_US", []).template, { name: "hello_world", language: { code: "en_US" } }); eq((templatePayload("234", "w", "en", [{ type: "text", text: "a" }]).template as any).components[0].type, "body");
});
Deno.test("Meta's answers in plain words", () => {
  eq(metaProblem(401, { code: 190 }).final, true); eq(metaProblem(429, { code: 130429 }).final, false); eq(metaProblem(500, null).final, false); eq(metaProblem(400, { code: 100, message: "Invalid appsecret_proof provided in the API argument" }).message.startsWith("The app secret"), true);
  eq(metaProblem(400, { code: 999, message: "Odd <b>" }).message, "Meta refused this (999): Odd b ");
});
