/**
 * V20.36: reads every word in the dark theme, also where the page checks do not go by themselves: with the pointer on a button, after a press,
 * in every tab, list, menu and window a page opens, and one step deeper in the Exam Portal. Everything runs against the pretend server.
 * Run: CRAWL=1 THEMES=dark PORTALS=admin VIEWS=examPortal WIDTHS=laptop node tests/browser/portals.browser.mjs
 */
import { faintText } from './layout-check.mjs';

// Every :hover, :focus and :active rule also applies while <html data-all-states> is set, so those colours can be read at once.
export const copyStates = () => {
  const walk = (box) => { for (let i = box.cssRules.length - 1; i >= 0; i--) { const r = box.cssRules[i]; if (r.selectorText && /:(hover|focus|focus-visible|active)\b/.test(r.selectorText) && !r.__copied) {
    const mark = ':is(html[data-all-states] *)', sel = r.selectorText.replace(/:(hover|focus-visible|focus|active)(?![\w-])/g, mark); try { box.insertRule(sel + '{' + r.style.cssText + '}', i + 1); } catch { /* a rule this browser cannot copy */ } } else if (r.cssRules && r.cssRules.length && !(r.media && !matchMedia(r.conditionText).matches)) walk(r); } };
  for (const s of document.styleSheets) { if (s.ownerNode.__states) continue; s.ownerNode.__states = true; try { walk(s); } catch { /* another site's file */ } }
};
const options = () => { const n = (c) => c.match(/[\d.]+/g).map(Number), l = (c) => { const f = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; }, out = new Set();
  for (const o of document.querySelectorAll('select:not([hidden]) option:first-child')) { if (!o.parentElement.getClientRects().length) continue; const a = n(getComputedStyle(o).color); let b = n(getComputedStyle(o).backgroundColor); if (b.length > 3 && b[3] === 0) b = n(getComputedStyle(o.parentElement).backgroundColor); if (b.length > 3 && b[3] < 1) continue; const [x, y] = [l(a), l(b)].sort((p, q) => q - p), r = (x + 0.05) / (y + 0.05); if (r < 4.5) out.add('list of choices in ' + (o.closest('select').id || o.closest('select').className) + ' ' + r.toFixed(1)); } return [...out]; };

// Reads what is on the screen now: as it is, with the pointer on everything, and with each accent colour and high contrast.
export async function darkRead(page, { min = 6.5, looks: more = true, scope = 'body' } = {}) {
  await page.evaluate(copyStates);
  const still = await page.evaluate(faintText, { min, scope }), list = await page.evaluate(options); await page.evaluate(() => { document.documentElement.dataset.allStates = ''; }); const over = await page.evaluate(faintText, { min: 4.5, scope }); await page.evaluate(() => { delete document.documentElement.dataset.allStates; });
  const looks = []; if (more) for (const [n, v] of [['accent', 'blue'], ['accent', 'green'], ['accent', 'purple'], ['accent', 'teal'], ['accent', 'rose'], ['contrast', 'high']]) { const was = await page.evaluate(([n, v]) => { const h = document.documentElement, was = h.getAttribute('data-ah-' + n); h.setAttribute('data-ah-' + n, v); return was; }, [n, v]); looks.push([await page.evaluate(faintText, { min: 4.5, scope }), ` (${v} ${n})`]); await page.evaluate(([n, v]) => { v === null ? document.documentElement.removeAttribute('data-ah-' + n) : document.documentElement.setAttribute('data-ah-' + n, v); }, [n, was]); }
  return [[still, ''], [list, ''], [over, ' (pointer on it)'], ...looks].flatMap(([l, how]) => l.map((t) => t + how));
}

export async function darkCrawl(page, { label, view, open, check, min = 6.5, depth = /^(examPortal|xportal|exams)$/.test(view) ? 2 : 1, cap = 45, shot }) {
  const bad = new Map(), home = new URL(page.url()).pathname; let places = 0; const was = new Set();
  const no = (d) => d.dismiss().catch(() => {}); page.on('dialog', no);
  const read = async (where) => { places++;
    let fresh = 0; for (const x of await darkRead(page, { min, looks: !/ > /.test(where) })) { const id = x.replace(/ [\d.]+ \(.*/, ''); if (!bad.has(id)) { bad.set(id, `${x} at ${where}`); fresh++; } } if (fresh && shot) await shot(`${label}_${view}_${places}`); };
  const buttons = () => page.evaluate(() => { const top = [...document.querySelectorAll('.mdl,dialog[open],[role=dialog]')].filter((x) => x.getClientRects().length).at(-1), box = top || document.querySelector('#main,main,#root'); if (!box) return []; const seen = new Set(), out = [];
    [...box.querySelectorAll('button,[role=tab],summary,tr.cl,[data-open],.xm-row')].forEach((b) => { if (!b.getClientRects().length || b.disabled || b.closest('.crumbs,header,.top')) return; const word = b.textContent.trim().replace(/\d+/g, '#').slice(0, 40), id = b.tagName + '|' + (b.matches('button,summary,[role=tab]') ? word : '') + '|' + String(b.className); if (seen.has(id) || /log ?out|sign ?out/i.test(word)) return; seen.add(id); out.push(id); }); return out; });
  const press = (id) => page.evaluate((want) => { const top = [...document.querySelectorAll('.mdl,dialog[open],[role=dialog]')].filter((x) => x.getClientRects().length).at(-1), box = top || document.querySelector('#main,main,#root'); for (const b of box.querySelectorAll('button,[role=tab],summary,tr.cl,[data-open],.xm-row')) { if (!b.getClientRects().length) continue; const word = b.textContent.trim().replace(/\d+/g, '#').slice(0, 40); if (b.tagName + '|' + (b.matches('button,summary,[role=tab]') ? word : '') + '|' + String(b.className) === want) { b.click(); return true; } } return false; }, id);
  const said = (m) => { if (process.env.SAY) console.log('    . ' + m); };
  // The Exam Portal remembers the exam that was open, so it starts from a clean browser each time; other pages only need opening again.
  const fresh = async () => { await page.evaluate(() => { sessionStorage.clear(); Object.keys(localStorage).forEach((k) => { if (!/^sb-|^ahct_appearance$/.test(k)) localStorage.removeItem(k); }); }); await page.goto(new URL(home, page.url()).href, { waitUntil: 'load' }); await page.waitForFunction(() => document.querySelector('[data-v]'), null, { timeout: 9000 }); await open(); };
  const start = async () => { if (depth > 1 || new URL(page.url()).pathname !== home) return fresh(); await page.evaluate(() => document.querySelectorAll('.mdl,.toast,.official-document-preview').forEach((x) => x.remove())); await open(); };
  await start(); await read('the page'); const todo = (await buttons()).map((b) => [b]); said(todo.join(' ; ')); let done = 0;
  while (todo.length && done < cap) { const path = todo.shift(); done++;
    try { await start(); let ok = true; for (const b of path) { ok = await press(b); if (!ok && b === path[0]) { await fresh(); ok = await press(b); } await page.waitForTimeout(depth > 1 ? 420 : 280); if (!ok) break; } if (!ok) { said('not found: ' + path.join(' > ')); continue; } const names = path.map((b) => b.split('|')[1] || b.split('|')[2].split(' ')[0]); await read(names.join(' > ')); if (path.length < (/xm-item/.test(path[0]) ? depth + 1 : /xm-seg|xm-tab|Copy/.test(path[0]) ? 1 : depth)) for (const b of await buttons()) if (!path.includes(b) && !/xm-item|xm-seg|Copy portal|Back/.test(b) && !(path.length > 1 && was.has(b))) todo.push([...path, b]); if (path.length === 1) (await buttons()).forEach((b) => was.add(b)); }
    catch (e) { if (/crashed|closed/i.test(e.message)) throw e; said(e.message.slice(0, 120)); await page.waitForTimeout(300); } }
  page.off('dialog', no); check(`${label} ${view}: every word is easy to read in all ${places} places`, !bad.size, '\n      ' + [...bad.values()].join('\n      ')); return places;
}

// Pieces that appear only with unusual data (a warning, a flagged exam, an earlier attempt, a failed upload). They are put on the page and read.
const PIECES = `<div class="panel" id="darkPieces"><p class="xm-warn">No intake chosen</p><p class="px-err">Camera problem</p><p class="acc-err">Not saved</p><span class="ex-req-mark">Required</span><p class="recruitment-preview-error">Not shown</p><ul class="xb-probs"><li>Row 2 has no email</li></ul>
<p class="ex-sched-state is-open">Open now</p><p class="ex-sched-state is-none">None open</p><p class="ex-kicker">Kicker</p><p class="ex-brief-kicker">Please read</p><p class="t-cat">Beginner</p><button type="button" class="linkish">Link button</button><ol class="xm-steps"><li>First step</li></ol><p class="al-meta">Two minutes ago</p>
<details class="xm-history" open><summary>History</summary>Text</details><details class="xm-adminhelp" open><summary>Help</summary>Text</details><a class="xm-doclink" href="#x">Document.pdf</a><div class="ex-history"><b>Attempts</b><ul class="ex-attempts"><li><span>Attempt 1</span><span>3 Dec</span><span>40</span><span>Passed</span></li></ul></div>
<div class="xm-integrity is-flagged"><h4>Supervision</h4><p>Left the page twice</p><ul class="xm-events"><li><time>10:02</time><span>Left page</span><span>20 s</span></li></ul></div><div class="xm-doc-body"><p class="sub">Loading the document</p></div><div class="recruitment-preview-body"><pre>Cover letter text</pre></div>
<table class="rt"><tbody><tr class="xm-flagged"><td>Ada <small>flagged</small></td></tr><tr class="xb-detail"><td>What to fix</td></tr></tbody></table><label class="role-permission-option"><span>Edit<small>What it allows</small></span></label></div>`;
export async function darkPieces(page, label, check) {
  await page.evaluate((h) => (document.querySelector('#main,main,#root') || document.body).insertAdjacentHTML('beforeend', h), PIECES);
  const bad = (await darkRead(page, { min: 4.5 })); await page.evaluate(() => document.querySelector('#darkPieces').remove()); check(`${label}: warnings, notes and lists that appear only sometimes are easy to read`, !bad.length, [...new Set(bad)].slice(0, 30).join(' | '));
}
