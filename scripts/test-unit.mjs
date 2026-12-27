/* Runs every unit test in tests/unit, a few at a time, each in its own process (npm run test:unit).
 * Every file runs even when one fails; the output of a failed file is shown in full at the end.
 * One file:  node tests/unit/<file>       A group:  node scripts/test-unit.mjs v20_2 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
const dir = 'tests/unit/', want = process.argv[2] || '', files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && f.includes(want)).sort(), failed = [], total = files.length, began = Date.now();
if (!total) { console.error('No unit test matches "' + want + '".'); process.exit(1); }
const run = (f) => new Promise((done) => {
  let out = ''; const p = spawn(process.execPath, [dir + f], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('error', (e) => { failed.push([f, e.message]); done(); }); p.on('close', (code) => { if (code) failed.push([f, out.trim()]); else console.log('ok    ' + f); done(); });
});
await Promise.all(Array.from({ length: Number(process.env.JOBS) || Math.min(3, availableParallelism()) }, async () => { while (files.length) await run(files.shift()); }));
for (const [f, out] of failed) console.error('\nFAIL  ' + f + '\n' + out);
console.log(`\n${total - failed.length} of ${total} unit test files passed in ${Math.round((Date.now() - began) / 1000)} s`); process.exit(failed.length ? 1 : 0);
