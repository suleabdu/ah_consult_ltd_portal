// V20.45: a stored document is drawn again when the name of someone who signed it was corrected.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n'), src = read('supabase/functions/student-document/index.ts');
const line = (name) => { const l = src.split('\n').find((x) => x.trim().startsWith(`const ${name}=`)); assert.ok(l, name); return l.replace(/:unknown\[\]\[\]|:Promise<string\[\]>/g, ''); };
const make = (facts, answer) => { const asked = []; const db = { rpc: async (n, a) => { asked.push([n, a.p_rows]); return answer; } }; return { ...new Function('doc', 'db', `${line('signedRows')}\n${line('nameMark')}\nreturn { signedRows, nameMark };`)({ metadata: facts && { facts } }, db), asked }; };
const a = ['s1', 't', 'c', 'Academic Coordinator'], empty = [null, 't', 'c', 'Academic Coordinator'];
let m = make({ signed_by: [a] }, { data: 'ab12' }); assert.deepEqual(m.signedRows([['s2']]), [a], 'the signature on the document stays'); assert.deepEqual(await m.nameMark([a]), ['nab12']); assert.deepEqual(m.asked, [['signature_names_mark', [a]]]);
m = make({ signed_by: [empty] }, {}); assert.deepEqual(m.signedRows([a]), [a], 'an empty place takes the signature added since');
m = make({ signed_by: [a] }, { data: 'x' }); assert.deepEqual(m.signedRows([]), [a], 'a receipt has its signer in its own record');
m = make(null, { error: {} }); assert.deepEqual(m.signedRows([empty, a]), [a]); assert.deepEqual(await m.nameMark([]), []); assert.equal(m.asked.length, 0); assert.deepEqual(await m.nameMark([a]), ['nx']);
assert.match(src, /look=\[DRAWING,published\.revision[^\n]*\.\.\.signMark\(signRecord\),\.\.\.names[,\]]/); assert.match(src, /look=\[DRAWING,identity\.revision[^\n]*\.\.\.await nameMark\(signedBy\)[,\]]/, 'the first issue carries the same mark');
assert.match(read('frontend/js/my-details.js'), /printed on every document you have signed, old and new/); assert.doesNotMatch(read('frontend/js/my-details.js'), /Earlier ones keep the old name/);
console.log('PASS a corrected signer name');
