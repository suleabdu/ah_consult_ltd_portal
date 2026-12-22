// Keeps the GitHub checks honest: the undefined-name lint must read the pages' real script addresses, routine
// dependency updates must be able to pass, and every SQL test file must be part of the suite that GitHub runs.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const lint = read('scripts/lint-pages.mjs');
assert.match(lint, /replace\(\/\^\\\/\/, ""\)/, 'script addresses starting with / are read'); assert.match(lint, /pages < 10[^\n]*process\.exit\(1\)/, 'finding no pages is a failure');

for (const f of ['scripts/update-checksums.mjs', 'scripts/validate.py']) for (const p of ['package.json', 'package-lock.json', '.github/workflows/ci.yml']) assert.ok(read(f).includes(`"${p}"`), `${f} leaves out ${p}, which dependency updates change`);
assert.doesNotMatch(read('docs/evidence/FILE_SHA256SUMS.txt'), /  (package(-lock)?\.json|\.github\/workflows\/ci\.yml)$/m);

// Packages compiled into frontend/vendor need a rebuild in the same commit, so they are not updated automatically.
const bot = read('.github/dependabot.yml'), dir = 'scripts/vendor/';
const bundled = new Set(readdirSync(new URL('../../' + dir, import.meta.url)).filter(f => f.endsWith('.js')).flatMap(f => [...read(dir + f).matchAll(/from\s+["']([^."'][^"']*)["']/g)].map(m => m[1].split('/').slice(0, m[1].startsWith('@') ? 2 : 1).join('/'))));
assert.ok(bundled.size >= 3); for (const name of [...bundled, 'esbuild']) assert.ok(bot.includes(`dependency-name: "${name}"`), name + ' is upgraded by hand');

const sql = read('scripts/test-sql.sh'); for (const f of readdirSync(new URL('../sql/', import.meta.url)).filter(f => f.endsWith('_regression.sql'))) assert.ok(sql.includes(f) || new RegExp(`for t in [^;]*\\b${f.replace('_regression.sql', '')}\\b`).test(sql), f + ' runs in the SQL suite');
assert.ok(read('scripts/test-sql-docker.sh').includes('scripts/test-sql.sh'), 'the local database check runs the same suite as GitHub');
console.log('PASS GitHub checks read the real pages, dependencies and SQL tests');
