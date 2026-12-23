#!/usr/bin/env node
/**
 * Outside watch (V20.6), run every half hour by .github/workflows/watch.yml. Opens the live pages and asks the database
 * two yes-or-no questions (are its own checks running, does anything urgent need attention). It signs in to nothing and
 * changes nothing. A failed run makes GitHub email the project owner; to avoid a mail every half hour, a continuing
 * problem fails a run again only after 6 hours (site) or 24 hours (alerts). Run by hand: node scripts/watch-site.mjs
 */
const SITE = (process.env.SITE_URL || 'https://ahconsultportal.vercel.app').replace(/\/$/, '');
const TRIES = Number(process.env.WATCH_TRIES || 3), WAIT = Number(process.env.WATCH_WAIT_MS || 10000);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function attempt(name, work) {
  let last = '';
  for (let i = 0; i < TRIES; i++) { try { return { value: await work() }; } catch (e) { last = e.message; if (i < TRIES - 1) await pause(WAIT); } }
  return { error: `${name}: ${last}` };
}
const get = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'site-watch', ...(options.headers || {}) } });
const page = (path, text) => attempt(path, async () => { const r = await get(SITE + path); if (r.status !== 200) throw Error('answered ' + r.status); if (!text.test(await r.text())) throw Error('opened, but its content is missing'); });

const pages = [['/', /AH Consult/i], ['/student-hub', /Student Hub/i], ['/apply', /<title>/i], ['/student-login', /<title>/i], ['/staff-login', /<title>/i], ['/exams', /Exam/i]];
const found = await Promise.all(pages.map(([p, t]) => page(p, t)));
const site = found.filter((x) => x.error).map((x) => x.error), attention = [];

const config = await attempt('/js/config.js', async () => {
  const t = await (await get(SITE + '/js/config.js')).text(), one = (k) => (new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`).exec(t) || [])[1];
  const c = { url: one('SUPABASE_URL'), key: one('SUPABASE_ANON_KEY') }; if (!c.url || !c.key) throw Error('the site settings are missing'); return c;
});
if (config.error) site.push(config.error);
else {
  const { url, key } = config.value, head = { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' };
  const [db, hook] = await Promise.all([
    attempt('database', async () => { const r = await get(url + '/rest/v1/rpc/system_watch_status', { method: 'POST', headers: head, body: '{}' }); if (!r.ok) throw Error('answered ' + r.status); return r.json(); }),
    // An empty request is refused politely when the payment address works; a missing or crashed one answers 404 or 5xx.
    attempt('payment webhook', async () => { const r = await get(url + '/functions/v1/payment-webhook'); if (r.status === 404 || r.status >= 500) throw Error('answered ' + r.status); })
  ]);
  if (db.error) site.push(db.error);
  else { if (!db.value.checks_running) attention.push('The automatic checks inside the system have stopped.'); if (db.value.attention) attention.push('An urgent alert is waiting. Sign in and open System health.'); }
  if (hook.error) site.push(hook.error);
}
for (const x of site) console.log('PROBLEM  ' + x);
for (const x of attention) console.log('ATTENTION  ' + x);
if (!site.length && !attention.length) { console.log(`OK: ${pages.length} pages, the database and the payment address answer; nothing urgent is waiting.`); process.exit(0); }

// Was the owner already emailed about this recently?
const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token } = process.env;
if (repo && token) {
  const since = new Date(Date.now() - (site.length ? 6 : 24) * 3600e3).toISOString().slice(0, 19) + 'Z';
  const r = await get(`https://api.github.com/repos/${repo}/actions/workflows/watch.yml/runs?status=failure&per_page=1&created=${encodeURIComponent('>=' + since)}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } }).then((x) => x.json()).catch(() => ({}));
  if (r.total_count > 0) { console.log('::warning::Still not solved; the owner was already emailed.'); process.exit(0); }
}
process.exit(1);
