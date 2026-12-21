import { readFileSync } from 'node:fs';
export function source(rel) {
  const path = new URL('../../' + rel, import.meta.url);
  const raw = readFileSync(path, 'utf8');
  if (!rel.startsWith('frontend/') || !rel.endsWith('.html')) return raw;
  const page = rel.split('/').at(-1).replace(/\.html$/, '');
  // Page areas split out of a dashboard script (V20.2+) live in frontend/js/admin/ and are loaded by the
  // page; include them so source checks follow the code wherever it now lives.
  const parts = [...raw.matchAll(/<script src="\/js\/admin\/([a-z0-9-]+)\.js(?:\?[^"]*)?"><\/script>/g)]
    .map(m => readFileSync(new URL('../../frontend/js/admin/' + m[1] + '.js', import.meta.url), 'utf8'));
  return [raw, readFileSync(new URL('../../frontend/js/pages/' + page + '.js', import.meta.url), 'utf8'), ...parts].join('\n');
}
