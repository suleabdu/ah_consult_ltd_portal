// V20.40: the list of email platforms, what is sent to the server, and the My details window of every staff dashboard.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8'), wait = (n = 5) => new Promise((r) => setTimeout(r, n)), esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function form(sender) {
  const w = new JSDOM('<main id="r"></main>', { runScripts: 'outside-only' }).window, sent = []; w.eval(read('frontend/js/admin/email-sender.js'));
  w.AHEmailSender.mount({ root: w.document.querySelector('#r'), esc, toast() {}, sb: { rpc: async (n) => ({ data: n === 'email_sender_get' ? { sender, allowed: true, waiting: 1 } : 1 }) }, api: async (n, b) => { sent.push(b); return { tested_to: 'x' }; } });
  await wait(); const f = w.document.querySelector('form'), set = (k, v) => { f.elements[k].value = v; if (k === 'provider') f.elements[k].onchange(); }, go = async () => { f.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); };
  return { w, f, set, go, sent, err: () => w.document.querySelector('[data-es-err]').textContent };
}
{ const x = await form(null); x.set('from_email', 'a@b.test'); await x.go(); assert.match(x.err(), /Enter the API key/); x.set('secret', 'xkeysib-1'); await x.go(); assert.equal(x.sent[0].provider, 'brevo', 'Brevo takes an API key and no user name'); assert.equal(x.sent[0].username, ''); }
{ const x = await form(null); x.set('from_email', 'a@b.test'); x.set('provider', 'brevosmtp'); x.set('secret', 'k'); await x.go(); assert.match(x.err(), /Enter the user name/); x.set('username', 'login@smtp-brevo.test'); await x.go();
  assert.deepEqual({ ...x.sent[0] }, { action: 'email_save', platform: 'Brevo, with an SMTP key', from_email: 'a@b.test', from_name: 'AH Student Hub', host: 'smtp-relay.brevo.com', port: 465, username: 'login@smtp-brevo.test', secret: 'k', provider: 'smtp' }); }
{ const x = await form(null); x.set('from_email', 'a@b.test'); x.set('provider', 'sendgrid'); x.set('secret', 'k'); await x.go(); assert.equal(x.sent[0].username, 'apikey'); assert.equal(x.sent[0].host, 'smtp.sendgrid.net'); }
{ const x = await form(null); x.set('from_email', 'a@b.test'); x.set('username', 'left over'); x.set('secret', 'for brevo'); x.set('provider', 'gmail'); assert.equal(x.f.elements.secret.value, '', 'a key never follows to another platform'); x.set('secret', 'k'); await x.go(); assert.equal(x.sent[0].provider, 'gmail'); assert.equal(x.sent[0].username, ''); }
{ const x = await form(null); x.set('from_email', 'a@b.test'); x.set('provider', 'other'); x.set('secret', 'k'); await x.go(); assert.match(x.err(), /name of the platform/); x.set('platform', 'Mine'); await x.go(); assert.match(x.err(), /mail server/); x.set('host', 'mail.mine.test'); x.set('port', '2587'); await x.go(); assert.equal(x.sent[0].port, 2587); assert.equal(x.sent[0].platform, 'Mine'); }
assert.doesNotMatch(read('frontend/js/admin/email-sender.js').match(/PORTS = .*/)[0], /\b(25|587)\b/);

const server = read('supabase/functions/admin-settings/index.ts'), mailer = read('supabase/functions/_shared/mailer.ts');
assert.match(server, /MAIL_PORTS\.includes\(port\)/); assert.match(server, /isBlockedHost\(host\)/); assert.match(mailer, /requireTLS: !secure/, 'a password never travels without encryption');
for (const p of ['tutor', 'hr-dashboard', 'admin-dashboard']) { const h = read(`frontend/${p}.html`); assert.match(h, /data-later="details" src="\/js\/my-details\.js/); assert.match(h, /src="\/js\/later\.js/); assert.match(read(`frontend/js/pages/${p}.js`), /AHAccount\?\.start\(/); }
assert.doesNotMatch(read('frontend/portal.html'), /my-details|staff-account/, 'students have their own page');

{ const w = new JSDOM('<header class="top"><span class="me">Old <span class="role">Finance</span></span></header>', { runScripts: 'outside-only' }).window, d = w.document, calls = []; w.eval(read('frontend/js/my-details.js'));
  const modal = (h) => { const m = d.createElement('div'); m.innerHTML = '<div class="mbox">' + h + '</div>'; d.body.append(m); return m; }; let got = null, refuse = true;
  w.AHMyDetails.open({ esc, modal, toast() {}, saved: (x) => { got = x; }, sb: { rpc: async (n, a) => { calls.push([n, a]); if (n === 'my_staff_details') return { data: { full_name: '<i>Old</i>', email: 'e@x.test', phone: '1', role: 'Finance' } }; if (refuse) { refuse = false; return { error: { message: 'Not today' } }; } return { data: { full_name: 'New Name' } }; } } });
  await wait(); const f = d.querySelector('form'), go = async () => { f.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); }, err = () => f.querySelector('.ih-err').textContent;
  assert.equal(f.elements.full_name.value, '<i>Old</i>'); await go(); assert.match(err(), /Nothing has changed/); f.elements.full_name.value = 'N3w'; await go(); assert.match(err(), /in letters/); f.elements.full_name.value = 'New Name';
  for (const bad of ['12', '+234 1', '0503 123 4567']) { f.elements.phone.value = bad; await go(); assert.match(err(), /valid phone/, bad); } f.elements.phone.value = '+44 20 7946 0958'; await go(); assert.equal(err(), 'Not today'); await go();
  assert.equal(JSON.stringify(calls.at(-1)), '["my_staff_details_save",{"p_details":{"full_name":"New Name","phone":"+44 20 7946 0958"}}]'); assert.equal(d.querySelector('.me').textContent, 'New Name Finance'); assert.equal(got.full_name, 'New Name'); assert.equal(d.querySelector('form'), null, 'the window closes'); }
console.log('PASS V20.40 email platforms and staff details');
