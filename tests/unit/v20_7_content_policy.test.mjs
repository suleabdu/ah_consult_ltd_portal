// V20.7: the site policy blocks inline handlers and inline style blocks, so none may be written by a script or a page.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = (p) => readFileSync(p, 'utf8'), files = (d, ext) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(ext)).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/'));
for (const f of [...files('frontend/js', '.js'), ...readdirSync('frontend').filter((x) => x.endsWith('.html')).map((x) => 'frontend/' + x)]) {
  if (f.endsWith('/config.js')) continue;
  assert.doesNotMatch(read(f), /\son(click|change|input|submit|load|error|toggle|key(down|up)|focus|blur)=["'\\]/, f + ' has an inline handler, which the live site blocks');
  if (!f.endsWith('/my-data.js')) assert.doesNotMatch(read(f), /<style[\s>]/, f + ' has an inline style block, which the live site blocks'); // my-data.js writes a file to download, not a page
  if (!f.endsWith('/theme.js')) assert.doesNotMatch(read(f), /createElement\(["']style["']\)/, f + ' makes an inline style block, which the live site blocks');
}
for (const f of ['frontend/vercel.json', 'frontend/_headers']) { const p = read(f); assert.match(p, /style-src-elem 'self' https:\/\/fonts\.googleapis\.com https:\/\/cdnjs\.cloudflare\.com;/, f); assert.match(p, /script-src 'self'; script-src-attr 'none'/, f); }
for (const p of ['admin-dashboard', 'hr-dashboard', 'portal', 'tutor']) assert.match(read(`frontend/${p}.html`), /\/js\/inline-handlers\.js\?v=20\.7/, p + ' has the shared handlers');
console.log('PASS V20.7 pages follow the site content policy');
