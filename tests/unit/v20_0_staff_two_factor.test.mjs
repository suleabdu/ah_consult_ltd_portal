// V20.0: two-factor sign-in stays OPTIONAL for staff. Administrators see who has set up an
// authenticator (migration 091) and can reset a lost one (admin-settings "mfa_reset").
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8');

// ---------- database: a read-only, administrator-only list; nothing enforced ----------
const sql = read('supabase/migrations/091_staff_two_factor_status.sql');
assert.match(sql, /function public\.staff_two_factor_status\(\)/);
assert.match(sql, /if not public\.is_admin\(\) then/, 'administrator-only');
assert.match(sql, /grant execute on function public\.staff_two_factor_status\(\) to authenticated;/);
assert.doesNotMatch(sql, /staff_role|require_staff_mfa|site_settings/, 'two-factor stays optional: staff permissions unchanged');
assert.ok(!existsSync('frontend/js/staff-mfa-guard.js'), 'no page forces two-factor');
assert.match(read('frontend/js/pages/staff-login.js'), /\$\('#mfaSkip'\)\.onclick=proceed/, 'staff can still skip two-factor at sign-in');

// ---------- reset of a lost authenticator ----------
assert.match(read('supabase/functions/_shared/lib.ts'), /export function sessionAal\(req: Request\): string/);
const settings = read('supabase/functions/admin-settings/index.ts');
assert.match(settings, /b\.action === "mfa_reset"[\s\S]*sessionAal\(req\) !== "aal2"[\s\S]*id === me\.id[\s\S]*deleteFactor[\s\S]*staff_two_factor_reset/, 'reset needs a verified admin session, refuses self, removes factors and is audited');
const lib = read('supabase/functions/_shared/lib.ts');
const src = lib.match(/export function sessionAal[\s\S]*?\n}\n/)[0].replace('export function', 'function').replace(/: Request/, '').replace(/\): string/, ')');
const sessionAal = new Function(src + '; return sessionAal;')();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const reqWith = (aal) => ({ headers: { get: () => 'Bearer x.' + b64({ aal }) + '.y' } });
assert.equal(sessionAal(reqWith('aal2')), 'aal2');
assert.equal(sessionAal(reqWith('aal1')), 'aal1');
assert.equal(sessionAal({ headers: { get: () => 'garbage' } }), '');

// ---------- admin panel ----------
assert.match(read('frontend/admin-dashboard.html'), /<script src="\/js\/staff-two-factor\.js\?v=\d+"><\/script>/);
const w = new JSDOM('<div id="root"></div>', { runScripts: 'outside-only' }).window;
w.eval(read('frontend/js/staff-two-factor.js'));
const called = [];
const sb = {
  rpc: async () => ({ data: [
    { staff_id: 'b', full_name: 'Tunde <Tutor>', email: 't@x.test', role: 'tutor', has_authenticator: false, authenticator_added: null },
    { staff_id: 'c', full_name: 'Grace', email: 'g@x.test', role: 'finance', has_authenticator: true, authenticator_added: '2026-12-02T00:00:00Z' },
    { staff_id: 'a', full_name: 'Ada Admin', email: 'ada@x.test', role: 'administrator', has_authenticator: true, authenticator_added: '2026-12-01T00:00:00Z' }
  ], error: null }),
  auth: { mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2' } }) } }
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = w.document.getElementById('root');
w.confirm = () => true;
w.AHStaffTwoFactor.mount({ root, sb, api: async (...a) => { called.push(a); }, toast: () => {}, esc, me: { id: 'a' } });
await new Promise((r) => setTimeout(r, 30));
assert.match(root.textContent, /Optional/);
assert.match(root.textContent, /2 of 3 staff have set it up/);
assert.equal(root.querySelectorAll('[data-tf-toggle]').length, 0, 'no switch to require it');
assert.ok(root.innerHTML.includes('Tunde &lt;Tutor&gt;'), 'names are escaped');
const resets = root.querySelectorAll('[data-tf-reset]');
assert.equal(resets.length, 1, 'reset only for others who have an authenticator');
resets[0].click();
await new Promise((r) => setTimeout(r, 30));
assert.equal(JSON.stringify(called[0]), '["admin-settings",{"action":"mfa_reset","staff_id":"c"}]');
console.log('PASS V20.0 staff two-factor stays optional; status list and authenticator reset for administrators');
