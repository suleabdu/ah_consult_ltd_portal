#!/usr/bin/env node
/**
 * V20.2 real-browser checks of the signed-in portals (Student Portal, tutor portal and admin dashboard) on synthetic data.
 * Serves ./frontend itself and answers every Supabase request with invented records (tests/browser/portal-fixtures.mjs),
 * so no real project, account or record is touched. Each menu page is opened at phone, tablet and laptop widths in the
 * light and dark themes and checked for:
 *   - no sideways scrolling, a page heading, no script errors;
 *   - accessibility (axe-core, WCAG 2 A/AA): any "critical" or "serious" finding fails the run.
 * Screenshots go to tests/browser/out/portals/ (git-ignored) for a visual review.
 *
 * Setup: npm ci (installs playwright and @axe-core/playwright). Locally the run uses the installed Microsoft Edge or
 * Google Chrome; in CI run `npx playwright install --with-deps chromium` first.
 * Run:   npm run test:portals          Options: PORTALS=student,tutor,admin  WIDTHS=phone  THEMES=dark  SHOTS=0
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { users, studentRpc, tutorTables, tutorRpc, adminTables, adminRpc } from './portal-fixtures.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url)), FRONT = join(HERE, '..', '..', 'frontend'), OUT = join(HERE, 'out', 'portals');
const MOCK = 'https://mock.supabase.test';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const list = (v, all) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : all);
const WIDTHS = { phone: { width: 375, height: 812, isMobile: true, hasTouch: true }, tablet: { width: 820, height: 1180, hasTouch: true }, laptop: { width: 1366, height: 800 } };
const want = { portals: list(process.env.PORTALS, ['student', 'tutor', 'admin']), widths: list(process.env.WIDTHS, Object.keys(WIDTHS)), themes: list(process.env.THEMES, ['light', 'dark']), shots: process.env.SHOTS !== '0' };
if (want.shots) mkdirSync(OUT, { recursive: true });

// ---- static server with clean addresses (/portal -> portal.html), like the live site ----
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') path = '/index.html';
  let file = normalize(join(FRONT, path));
  if (!extname(file) && existsSync(file + '.html')) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}`;

// ---- a signed-in session the Supabase client accepts without a network round trip ----
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function session(u) {
  const now = Math.floor(Date.now() / 1000), exp = now + 86400;
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: { full_name: u.name }, factors: [], created_at: new Date().toISOString() };
  const token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, aal: 'aal1', amr: [{ method: 'password', timestamp: now }], session_id: 's1', exp, iat: now }) + '.sig';
  return { user, value: JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresh', user }) };
}

const PORTALS = {
  student: { path: '/portal', user: users.student, rpc: studentRpc, tables: { courses: studentRpc.portal_data.catalog, intakes: studentRpc.portal_data.open_intakes } },
  tutor: { path: '/tutor', user: users.tutor, rpc: tutorRpc, tables: tutorTables },
  admin: { path: '/admin-dashboard', user: users.admin, rpc: adminRpc, tables: adminTables }
};

function mockSupabase(route, portal, s, seen) {
  const req = route.request(), url = new URL(req.url()), p = url.pathname, accept = req.headers()['accept'] || '';
  if (process.env.TRACE) console.log('    mock', req.method(), p + url.search, accept);
  const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
  if (req.method() === 'OPTIONS') return reply(undefined, 204);
  if (p.startsWith('/auth/v1/user')) return reply(s.user);
  if (p.startsWith('/auth/v1/factors') || p.startsWith('/auth/v1/logout')) return reply({});
  if (p.startsWith('/auth/v1/')) return reply({});
  if (p.startsWith('/rest/v1/rpc/')) {
    const name = p.slice('/rest/v1/rpc/'.length); seen.add('rpc:' + name);
    return reply(Object.prototype.hasOwnProperty.call(portal.rpc, name) ? portal.rpc[name] : null);
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.slice('/rest/v1/'.length); seen.add('table:' + table);
    // Apply simple PostgREST filters (col=eq.value, col=in.(a,b)) so lookups by id return the right row.
    let rows = portal.tables[table] || [];
    for (const [col, raw] of url.searchParams) {
      const m = /^(eq|in)\.(.*)$/.exec(raw); if (!m || ['select', 'order', 'limit', 'offset'].includes(col)) continue;
      const vals = m[1] === 'eq' ? [m[2]] : m[2].replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''));
      rows = rows.filter((r) => !(col in r) || vals.includes(String(r[col])));
    }
    if (req.method() !== 'GET') return reply(rows.slice(0, 1));
    if (accept.includes('vnd.pgrst.object')) return rows.length ? reply(rows[0]) : reply({ code: 'PGRST116', message: 'No rows' }, 406);
    return reply(rows);
  }
  if (p.startsWith('/storage/v1/')) return reply({ signedURL: '/storage/v1/object/sign/x', signedUrl: MOCK + '/storage/v1/object/sign/x' });
  if (p.startsWith('/functions/v1/')) return reply({ ok: true });
  if (p.startsWith('/realtime/')) return route.abort();
  return reply({});
}

const launch = async () => {
  if (process.env.CI) return chromium.launch();
  for (const channel of ['msedge', 'chrome']) { try { return await chromium.launch({ channel }); } catch { /* try the next installed browser */ } }
  return chromium.launch();
};
const browser = await launch();
let failures = 0, checks = 0;
const findings = new Map();
const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); } };

for (const key of want.portals) {
  const portal = PORTALS[key], s = session(portal.user), seen = new Set();
  for (const theme of want.themes) for (const wname of want.widths) {
    const ctx = await browser.newContext({ viewport: { width: WIDTHS[wname].width, height: WIDTHS[wname].height }, isMobile: !!WIDTHS[wname].isMobile, hasTouch: !!WIDTHS[wname].hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
    await ctx.addInitScript(([k, v, t]) => { try { localStorage.setItem(k, v); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch (_) { /* storage blocked */ } }, ['sb-mock-auth-token', s.value, theme]);
    await ctx.route('**/js/config.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
    await ctx.route(MOCK + '/**', (r) => mockSupabase(r, portal, s, seen));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => (r.request().url().startsWith(MOCK) ? r.fallback() : r.abort()));
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED|ERR_BLOCKED|WebSocket connection to 'wss:\/\/mock\.supabase\.test/.test(m.text())) errors.push(m.text()); });
    await page.goto(base + portal.path, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('[data-v]').length > 0, null, { timeout: 15000 }).catch(() => {});
    const label = `${key} ${wname} ${theme}`;
    if (!(await page.evaluate(() => document.querySelectorAll('[data-v]').length > 0))) { check(label + ': portal opens', false, (await page.evaluate(() => (document.querySelector('#gate:not([hidden])') || document.querySelector('#root') || document.body).innerText).catch(() => '')).slice(0, 200) + ' @' + page.url() + ' ' + errors.join('; ')); await ctx.close(); continue; }
    const views = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-v]')].filter((b) => b.getAttribute('aria-disabled') !== 'true').map((b) => b.dataset.v))]);
    for (const v of views) {
      errors.length = 0;
      // Portals use PCgo(); the admin dashboard follows the #page address (popstate).
      await page.evaluate((id) => { if (typeof window.PCgo === 'function') return window.PCgo(id); history.pushState({ v: id }, '', '#' + id); dispatchEvent(new PopStateEvent('popstate', { state: { v: id } })); }, v);
      await page.waitForTimeout(350);
      const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, h1: [...document.querySelectorAll('#root h1, main h1, #main h1')].filter((h) => h.getClientRects().length).length, theme: document.documentElement.getAttribute('data-ah-theme') }));
      check(`${label} ${v}: no sideways scrolling`, m.overflow <= 1, m.overflow + 'px');
      check(`${label} ${v}: has a page heading`, m.h1 >= 1);
      check(`${label} ${v}: no script errors`, errors.length === 0, errors.slice(0, 3).join('; '));
      if (wname === 'phone' || want.widths.length === 1) {
        check(`${label} ${v}: ${theme} theme applied`, m.theme === theme, String(m.theme));
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('[role=status][style*="position:fixed"]').analyze();
        for (const x of axe.violations.filter((x) => x.impact === 'critical' || x.impact === 'serious')) {
          const id = `${key} ${theme}: ${x.id}`, where = findings.get(id) || { help: x.help, views: new Set(), sample: x.nodes[0]?.target?.join(' ') || '' };
          where.views.add(v); findings.set(id, where);
          if (process.env.AXE_DETAIL) for (const n of x.nodes.slice(0, Number(process.env.AXE_DETAIL) > 1 ? 999 : 6)) console.log(`    ${x.id} [${v}] ${n.target.join(' ')} :: ${(n.any[0] || n.all[0] || n.none[0] || {}).message || ''}`.slice(0, 300));
        }
      }
      if (want.shots) await page.screenshot({ path: join(OUT, `${key}_${v}_${wname}_${theme}.png`), fullPage: wname === 'phone' });
    }
    console.log(`  ${label}: ${views.length} pages checked`);
    await ctx.close();
  }
}
for (const [id, f] of findings) check(`accessibility ${id}`, false, `${f.help} (${[...f.views].join(', ')}) e.g. ${f.sample}`);
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} portal check(s) failed` : `\nAll ${checks} portal checks passed`);
process.exit(failures ? 1 : 0);
