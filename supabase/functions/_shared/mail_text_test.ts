import { authLetter, isEmail, isMailHost, letter, mailProblem, signedBy } from "./mail-text.ts";
const eq = (a: unknown, b: unknown, m = "") => { if (a !== b) throw new Error(`${m} expected ${b}, got ${a}`); };
Deno.test("addresses and server names", () => {
  for (const s of ["a@b.com", "first.last+x@mail.example.org"]) eq(isEmail(s), true, s);
  for (const s of ["", null, "a@b", "a b@c.com", "a@b.com,c@d.com", "a@b.com\nBcc: x@y.com", "<a@b.com>"]) eq(isEmail(s), false, String(s));
  eq(isMailHost("mail.example.com"), true);
  for (const s of ["127.0.0.1", "[::1]", "localhost", "db.internal", "mail.local", "mail", "mail.example.com:25", "http://mail.example.com", ""]) eq(isMailHost(s), false, s);
});
Deno.test("a letter never carries markup from the message, or a script link", () => {
  const m = letter("Hi <b>", "<img src=x>\nBye", { url: "javascript:alert(1)", label: "Go" });
  eq(m.html.includes("<img"), false); eq(m.html.includes("<b>"), false); eq(m.html.includes("javascript:"), false); eq(m.html.includes("<br>Bye"), true); eq(m.text.includes("javascript:"), false);
  eq(letter("A", "B", { url: "https://x.test/?a=1&b=2", label: "Go" }).html.includes('href="https://x.test/?a=1&amp;b=2"'), true);
});
Deno.test("mailbox problems and address problems are told apart", () => {
  for (const e of [{ code: "EAUTH", responseCode: 535 }, { status: 401 }, { code: "ETIMEDOUT" }, { code: "EDNS" }, { name: "TimeoutError" }]) eq(mailProblem(e).sender, true, JSON.stringify(e));
  for (const e of [{ code: "EENVELOPE", responseCode: 550 }, { status: 422 }, {}, null]) eq(mailProblem(e).sender, false, JSON.stringify(e));
});
Deno.test("sign-in emails", () => {
  const m = authLetter("https://p.test/", { email_action_type: "recovery", token_hash: "ab&c", redirect_to: "https://site.test/forgot-password?next=apply" })!;
  eq(m.text.includes("https://p.test/auth/v1/verify?token=ab%26c&type=recovery&redirect_to=https%3A%2F%2Fsite.test%2Fforgot-password%3Fnext%3Dapply"), true);
  eq(authLetter("https://p.test", { email_action_type: "constructor", token_hash: "x" }), null); eq(authLetter("https://p.test", { email_action_type: "recovery" }), null);
});
Deno.test("only a fresh, correctly signed request is accepted", async () => {
  const raw = new Uint8Array(32).fill(7), secret = "v1,whsec_" + btoa(String.fromCharCode(...raw)), now = 1_800_000_000_000, ts = String(now / 1000), body = '{"a":1}';
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`id1.${ts}.${body}`)))));
  const h = (o = {}) => new Headers({ "webhook-id": "id1", "webhook-timestamp": ts, "webhook-signature": "v1,AAAA v1," + sig, ...o });
  eq(await signedBy(secret, h(), body, now), true); eq(await signedBy(secret, h(), body + " ", now), false); eq(await signedBy(secret, h(), body, now + 600_000), false);
  eq(await signedBy("", h(), body, now), false); eq(await signedBy("v1,whsec_", h(), body, now), false); eq(await signedBy(secret, h({ "webhook-signature": "" }), body, now), false);
});
