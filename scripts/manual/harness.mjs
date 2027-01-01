// Opens the site's own pages on the invented records in records.mjs, for the manual's pictures. Touches no real project.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { roles, courses, intakes, people, applications, examServer, branding, whatsapp, emailDesign } from './records.mjs';
const FRONT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'frontend'), MOCK = 'https://mock.supabase.co';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); let file = normalize(join(FRONT, p === '/' ? 'index.html' : p)); if (!extname(file)) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
}).listen(0);
export const base = `http://localhost:${server.address().port}`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function session(u) {
  const now = Math.floor(Date.now() / 1000), user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: { full_name: u.name, phone: '08000000002' }, factors: [], created_at: new Date().toISOString() };
  const token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, aal: 'aal1', amr: [{ method: 'password', timestamp: now }], session_id: 's1', exp: now + 86400, iat: now }) + '.sig';
  return { user, value: JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'r', user }) };
}
const FACE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150"><rect width="120" height="150" fill="#efe5d5"/><circle cx="60" cy="58" r="25" fill="#945f08"/><path d="M12 150c4-38 24-54 48-54s44 16 48 54z" fill="#945f08"/></svg>`;
export const launch = async () => { for (const channel of ['msedge', 'chrome']) { try { return await chromium.launch({ channel }); } catch { /* next */ } } return chromium.launch(); };

/** Opens a page as one role ('student', 'admin', …), as the applicant ('applicant') or signed out (null). */
export async function open(browser, role, { width = 1280, height = 800, theme = 'light', app = null, scale = 2 } = {}) {
  const portal = roles[role], u = portal ? portal.user : role ? people[role] : null, s = u && session(u), phone = width < 700, state = { app };
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme, timezoneId: 'Africa/Lagos', locale: 'en-GB' });
  await ctx.addInitScript(([v, t]) => { try { if (v) localStorage.setItem('sb-mock-auth-token', v); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch { /* blocked */ } }, [s && s.value, theme]);
  const ownApp = (o) => ({ ...applications.find((a) => a.user_id === people.applicant.id), form_data: {}, passport_path: null, ...o });
  await ctx.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, name = p.split('/').pop();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return route.continue(); // the site's own fonts, so the pictures look as they do live
    if (url.origin !== MOCK || p.startsWith('/realtime/')) return route.abort();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body ?? null) });
    if (req.method() === 'OPTIONS') return reply({});
    if (p.startsWith('/auth/v1/user')) return s ? reply(s.user) : reply({}, 401);
    if (p.startsWith('/auth/v1/')) return reply({});
    const body = (() => { try { return req.postDataJSON() || {}; } catch { return {}; } })();
    if (p === '/functions/v1/exam-portal') return reply(examServer(body));
    if (p === '/functions/v1/create-application') { state.app = ownApp({ ...state.app, status: 'pending_payment', payment_claimed_at: null }); return reply({ application: state.app }); }
    if (p === '/functions/v1/document-branding') return reply(branding);
    if (p === '/functions/v1/admin-communications') return reply(whatsapp(body));
    if (p === '/functions/v1/admin-settings' && body?.action === 'email_preview') return reply(emailDesign(body));
    if (p.startsWith('/functions/v1/')) return reply({ ok: true });
    if (p.startsWith('/storage/v1/')) return p.includes('/object/sign') && req.method() === 'POST' ? reply({ signedURL: '/object/x.svg', signedUrl: MOCK + '/x' }) : req.method() === 'GET' ? route.fulfill({ contentType: 'image/svg+xml', body: FACE }) : reply({});
    if (p.startsWith('/rest/v1/rpc/')) {
      if (role === 'applicant') {
        if (name === 'start_application') { state.app = ownApp({ status: 'draft', payment_claimed_at: null }); return reply(state.app); }
        if (name === 'save_application_form') { state.app = { ...state.app, form_data: body.p_form, passport_path: body.p_passport }; return reply(state.app); }
        if (name === 'submit_application') { state.app = { ...state.app, status: 'submitted', student_id: 'AHS-2027-002' }; return reply(state.app); }
        if (name === 'claim_payment') { state.app = { ...state.app, payment_claimed_at: new Date().toISOString(), payment_review: 'pending' }; return reply(state.app); }
        return reply(null);
      }
      if (name === 'document_design_settings') return reply(branding);
      const f = portal && portal.rpc[name]; return reply(typeof f === 'function' ? f(body) : f);
    }
    let rows = (portal ? portal.tables : { courses, intakes: intakes.slice(0, 1), packages: [{ code: 'FULL', name: 'Full Package', fee_ngn: 400000, is_active: true }], applications: state.app ? [state.app] : [], application_courses: [{ course_code: 'SKUP1', fee_ngn: 60000 }], profiles: u ? [{ id: u.id, full_name: u.name, phone: '08000000002', email: u.email }] : [] })[name] || [];
    for (const [col, raw] of url.searchParams) {
      const m = /^(eq|in)\.(.*)$/.exec(raw); if (!m || ['select', 'order', 'limit', 'offset'].includes(col)) continue;
      const vals = m[1] === 'eq' ? [m[2]] : m[2].replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); rows = rows.filter((r) => !(col in r) || vals.includes(String(r[col])));
    }
    if (req.method() !== 'GET') return reply((req.headers().accept || '').includes('pgrst.object') ? rows[0] : rows.slice(0, 1));
    return (req.headers().accept || '').includes('pgrst.object') ? (rows[0] ? reply(rows[0]) : reply({ code: 'PGRST116', message: 'No rows' }, 406)) : reply(rows);
  });
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
  const page = await ctx.newPage(); page.problems = [];
  page.on('pageerror', (e) => page.problems.push(e.message));
  if (portal) { await page.goto(base + portal.path, { waitUntil: 'load' }); await page.waitForFunction(() => document.querySelectorAll('[data-v]').length > 0, null, { timeout: 15000 }); await page.waitForTimeout(500); }
  return { ctx, page, state };
}
export async function go(page, id) {
  await page.evaluate((v) => { if (typeof window.PCgo === 'function') return window.PCgo(v); history.pushState({ v }, '', '#' + v); dispatchEvent(new PopStateEvent('popstate', { state: { v } })); }, id);
  await page.waitForFunction(() => [...document.querySelectorAll('#root h1, main h1, #main h1')].some((h) => h.getClientRects().length), null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(450); await page.evaluate(() => scrollTo(0, 0));
}
export const stop = () => server.close();
