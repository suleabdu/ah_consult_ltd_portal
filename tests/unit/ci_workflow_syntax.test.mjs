// Guards the GitHub Actions workflow files against YAML that GitHub rejects before any job
// starts ("Invalid workflow file"). A GitHub expression (${{ ... }}) inside an inline
// { key: value } mapping breaks the YAML parser because of its own braces. Use block style.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../../.github/workflows/', import.meta.url);
const files = fs.readdirSync(dir).filter(f => /\.ya?ml$/.test(f));
assert.ok(files.length > 0, 'workflow files exist');
for (const f of files) {
  const lines = fs.readFileSync(new URL(f, dir), 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const code = line.replace(/\s#.*$/, '');
    const flow = /:\s*\{[^}]*\$\{\{/.test(code);
    assert.ok(!flow, `${f}:${i + 1} puts a \${{ }} expression inside an inline { } mapping; write it in block style`);
    assert.ok(!/\t/.test(line.match(/^\s*/)[0]), `${f}:${i + 1} is indented with a tab`);
  });
  assert.match(lines.join('\n'), /^jobs:/m, `${f} defines jobs`);
}
console.log('CI workflow syntax: all checks passed');
