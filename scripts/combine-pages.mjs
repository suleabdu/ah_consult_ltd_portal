/* V20.23: joins each portal page's own style files and scripts into a few files when the site is published, so a page
 * needs about 10 downloads instead of up to 90. The source files stay separate; only the published copy changes.
 *
 * Run:  node scripts/combine-pages.mjs [folder] [output folder]     (Vercel runs it on frontend/ itself: see frontend/vercel.json)
 *
 * What it keeps exactly as written: the order of styles and of scripts, js/config.js on its own (the settings of the
 * deployment), the shared Supabase library on its own (all pages use one saved copy), and every original file, which
 * stays available at its address. Scripts marked data-later="name" are joined too, but still only load when asked for
 * (js/later.js). Everything is worked out before anything is written: an error stops the build and the live site stays. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { Script } from 'node:vm';
import { pathToFileURL } from 'node:url';

export const PAGES = ['portal', 'tutor', 'admin-dashboard', 'hr-dashboard', 'exams', 'apply', 'staff-login', 'student-login'];
const ALONE = ['/js/config.js', '/vendor/supabase.min.js'];
const SCRIPT = /<script([^>]*?)\ssrc="(\/[^"]+)"([^>]*)><\/script>/g, STYLE = /<link rel="stylesheet" href="(\/css\/[^"]+)">/g;
// Notes for developers stay in the source files: style comments and the note at the top of a script are not published.
const plainCss = (t) => t.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[\s\S]*?\*\//g, (m, text) => text || '').replace(/\n\s*\n+/g, '\n');
const plainJs = (t) => t.replace(/^(?:\s*\/\*[\s\S]*?\*\/)+\s*/, '');
const bare = (u) => u.split('?')[0], hash = (t) => createHash('sha256').update(t).digest('hex').slice(0, 10);

export function combine(dir) {
  const read = (u) => readFileSync(join(dir, bare(u)), 'utf8').replace(/^\uFEFF/, ''), files = new Map(), names = new Map(), html = new Map();
  // The same list of files on two pages is one shared file.
  const add = (page, kind, list, text) => {
    const key = kind + list.map(bare).join('|'); let name = names.get(key);
    if (!name) { name = `/bundle/${page}-${[...names.values()].filter((n) => n.startsWith(`/bundle/${page}-`)).length + 1}.${kind}`; names.set(key, name); files.set(name, text); }
    return `${name}?v=${hash(files.get(name))}`;
  };
  const host = (/https:\/\/[a-z0-9]+\.supabase\.co/.exec(read('/js/config.js')) || [])[0];
  for (const page of PAGES) {
    let t = readFileSync(join(dir, page + '.html'), 'utf8');
    const css = [...t.matchAll(STYLE)].map((m) => m[1]);
    if (css.length > 1) {
      const first = t.search(STYLE), outside = t.slice(first).search(/<link[^>]+href="https?:[^"]+"[^>]*rel="stylesheet"/);
      if (outside >= 0) throw new Error(`${page}: a style from another site comes after our own, so joining would change the order`);
      const text = css.map((u) => {
        const s = read(u); if (/@import|@charset/.test(s)) throw new Error(`${u}: @import cannot be joined`);
        return plainCss(s).replace(/url\((['"]?)\.\.\//g, 'url($1/').replace(/url\((['"]?)(?!\/|data:|https?:|#|['"])/g, 'url($1/css/');
      }).join('\n');
      let n = 0; t = t.replace(STYLE, () => (n++ ? '' : `<link rel="stylesheet" href="${add(page, 'css', css, text)}">`));
    }
    // Neighbouring scripts (nothing but spaces between them) of the same kind become one.
    const out = [], runs = []; let last = 0;
    for (const m of t.matchAll(SCRIPT)) {
      const attr = (m[1] + m[3]).trim(), later = (/data-later="([a-z]+)"/.exec(attr) || [])[1] || '', other = attr.replace(/type="text\/x-later"|data-later="[a-z]+"/g, '').trim();
      const run = runs.at(-1), alone = ALONE.includes(bare(m[2])) || other, touching = run && !t.slice(run.end, m.index).trim();
      if (touching && !alone && !run.alone && run.later === later) { run.list.push(m[2]); run.end = m.index + m[0].length; }
      else runs.push({ start: m.index, end: m.index + m[0].length, list: [m[2]], later, alone });
    }
    for (const r of runs) {
      if (r.alone || r.list.length < 2) continue;
      const text = r.list.map((u) => `/* ${bare(u)} */\n${plainJs(read(u))}`).join('\n;\n');
      new Script(text, { filename: page });          // stops the build if the joined file cannot be read by a browser
      const src = add(page, 'js', r.list, text);
      out.push(t.slice(last, r.start), r.later ? `<script type="text/x-later" data-later="${r.later}" data-parts="${r.list.join(' ')}" src="${src}"></script>` : `<script src="${src}"></script>`); last = r.end;
    }
    t = out.join('') + t.slice(last);
    if (host) t = t.replace('<title>', `<link rel="preconnect" href="${host}" crossorigin><title>`);
    html.set(page + '.html', t);
  }
  // Every page: a file's address carries a fingerprint of its contents, so a browser may keep it for a year and still
  // gets a changed file at once. js/config.js is left out: it is written for each deployment.
  const prints = new Map(), print = (u) => { if (!prints.has(u)) prints.set(u, existsSync(join(dir, u)) ? hash(readFileSync(join(dir, u))) : ''); return prints.get(u); };
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.html'))) {
    const t = html.get(name) ?? readFileSync(join(dir, name), 'utf8');
    html.set(name, t.replace(/\b(src|href)="(\/(?:js|css|assets)\/[^"?#]+)(?:\?v=[^"#]*)?"/g, (all, attr, u) => (u === '/js/config.js' || !print(u) ? all : `${attr}="${u}?v=${print(u)}"`)));
  }
  // A student signs in on /apply and lands on the Student Portal: js/instant-pages.js fetches these while the form is filled in.
  const next = [...(html.get('portal.html') || '').matchAll(/<(?:script src|link rel="stylesheet" href)="(\/(?:bundle|vendor)\/[^"]+)"/g)].map((m) => m[1]), login = html.get('apply.html');
  if (login) html.set('apply.html', login.replace('</head>', next.filter((u) => !login.includes(`"${u}"`)).map((u) => `<link rel="ah-next" href="${u}">`).join('') + '</head>'));
  return { files, html };
}

export function build(from, to = from) {
  const src = resolve(from), dest = resolve(to), { files, html } = combine(src);
  if (dest !== src) cpSync(src, dest, { recursive: true });
  mkdirSync(join(dest, 'bundle'), { recursive: true });
  for (const [n, t] of files) writeFileSync(join(dest, n), t);
  for (const [n, t] of html) writeFileSync(join(dest, n), t);
  return { files, html };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const from = process.argv[2] || 'frontend', to = process.argv[3];
  if (!existsSync(join(from, 'portal.html'))) throw new Error('No portal.html in ' + resolve(from));
  // Joining changes the pages, so on a developer's computer it only ever writes to another folder.
  if (!to && !process.env.VERCEL) throw new Error('Name an output folder: node scripts/combine-pages.mjs frontend dist');
  const { files, html } = build(from, to); console.log(`Prepared ${html.size} pages and ${files.size} joined files.`);
}
