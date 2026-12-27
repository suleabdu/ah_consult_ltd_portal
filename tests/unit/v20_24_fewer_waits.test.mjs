// V20.24: a portal's own questions go out together with the approval check, but never before two-factor is settled,
// and an account that fails the check still gets nowhere.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(new URL('../../frontend/js/' + p, import.meta.url), 'utf8');
async function boot({ staff, next = 'aal1', begin = true }) {
  const log = [], dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/tutor', runScripts: 'outside-only' }), w = dom.window; let answer;
  w.APPLY_CONFIG = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k' }; w.AHGrading = { band() {}, tone() {} };
  const sb = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }), signOut: async () => { log.push('signed out'); }, mfa: { getAuthenticatorAssuranceLevel: async () => { log.push('two-factor'); return { data: { nextLevel: next, currentLevel: 'aal1' } }; } } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => { log.push('staff asked'); return new Promise((r) => { answer = () => r({ data: staff }); }); } }) }) }) };
  w.supabase = { createClient: () => sb }; w.eval(read('portal-core.js').replace(/location\.replace\(/g, 'window.__leave('));
  w.__leave = (to) => log.push('leaves to ' + to);
  const p = w.PC.boot({ role: 'tutor', loginUrl: 'staff-login', ...(begin && { begin: (s, u) => { log.push('questions for ' + u.id); return { ok: 1 }; } }) });
  await new Promise((r) => setTimeout(r, 20)); const waiting = [...log]; if (answer) answer(); const ctx = await p; return { ctx, log, waiting, done: () => w.close() };
}
const ok = { status: 'approved', role: 'tutor' };
let t = await boot({ staff: ok }); assert.deepEqual(t.waiting, ['two-factor', 'questions for u1', 'staff asked'], 'asked while the check is still waiting'); assert.equal(t.ctx.begun.ok, 1); t.done();
t = await boot({ staff: ok, next: 'aal2' }); assert.equal(t.ctx, null); assert.deepEqual(t.log, ['two-factor', 'leaves to staff-login'], 'nothing is asked before the authenticator code'); t.done();
for (const staff of [null, { status: 'pending', role: 'tutor' }, { status: 'approved', role: 'viewer' }]) { t = await boot({ staff }); assert.equal(t.ctx, null); assert.ok(t.log.includes('signed out') && t.log.includes('leaves to staff-login')); t.done(); }
t = await boot({ staff: ok, begin: false }); assert.equal(t.ctx.begun, null); t.done();
// Admin and HR follow the same order: two-factor, then the questions with the approval check, then the page.
const order = (s, ...parts) => parts.reduce((at, p) => { const i = s.indexOf(p, at); assert.ok(i >= 0, 'missing or out of order: ' + p); return i; }, 0);
const admin = read('pages/admin-dashboard.js'); order(admin, 'getAuthenticatorAssuranceLevel()', "location.replace('/staff-login')", 'const ASK=', "sb.from('staff').select('*').eq('id'", "me.status!=='approved'", "$('#app').hidden=false");
assert.match(admin, /delete begun\[n\];return p/, 'a later load asks again instead of showing the first answers');
const hr = read('pages/hr-dashboard.js'); order(hr, 'getAuthenticatorAssuranceLevel()', "location.replace('/staff-login')", "staff.status!=='approved'", 'const menuReady=', 'await Promise.all([load(),menuReady])', 'PC.shell(');
assert.match(hr, /asked\.get\(r\.code\)\|\|mayAssign\(r\.code\)/); assert.match(read('pages/tutor.js'), /begun \|\| questions\(sb, user\); begun = null;/);
console.log('V20.24 fewer waits tests: passed');
