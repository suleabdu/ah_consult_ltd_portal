import { authLetter, isEmail, isMailHost, letter, mailProblem, signedBy, signInHelp } from "./mail-text.ts";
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
Deno.test("a refused sign-in says what to put right, and never shows the key", () => {
  const h = (o: any, e: any) => signInHelp({ provider: "smtp", from_email: "a@b.test", username: "u", host: "smtp-relay.brevo.com", secret: "xsmtpsib-123456", ...o }, e), has = (t: string, w: string) => eq(t.includes(w), true, t), no = { code: "EAUTH", responseCode: 535, response: "535 5.7.8 Authentication failed" };
  has(h({}, { code: "EAUTH", responseCode: 525, response: "525 5.7.1 Unauthorized IP address" }), "Authorized IPs"); has(h({}, no), "xsmtpsib-"); has(h({}, no), "535 5.7.8 Authentication failed");
  has(h({ secret: "xkeysib-1" }, no), "API key"); has(h({ provider: "brevo", host: null, secret: "xkeysib-1" }, { status: 401, detail: "Key not found" }), "Key not found"); has(h({ provider: "brevo", host: null, secret: "xsmtpsib-1" }, { status: 401 }), "SMTP key"); has(h({ provider: "brevo", host: null }, { status: 401, detail: "We have detected you are using an unrecognised IP address 1.2.3.4" }), "Authorized IPs"); has(h({ username: "smtp-relay.brevo.com" }, no), "name of the mail server"); has(h({ host: "smtp.zoho.com" }, no), "own domain"); has(h({ host: "smtp.sendgrid.net" }, no), "SG.");
  has(h({ provider: "gmail", host: null, secret: "Password1" }, { code: "EAUTH", responseCode: 534 }), "16 letters"); has(h({ provider: "gmail", host: null, secret: "abcdefghijklmnop" }, no), "Create a new one"); has(h({ provider: "resend", host: null, secret: "x" }, { status: 401 }), "re_");
  eq(h({ host: "notbrevo.com" }, no).includes("Brevo"), false); eq(h({}, { ...no, response: "535 bad xsmtpsib-123456 <b>" }).includes("123456"), false); eq(h({}, { code: "ETIMEDOUT" }), mailProblem({ code: "ETIMEDOUT" }).message);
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
