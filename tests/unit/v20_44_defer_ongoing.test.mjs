// V20.44: the Defer a course page offers the ongoing courses only, and names the completed ones.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const src = readFileSync(new URL('../../frontend/js/pages/portal.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), at = src.indexOf(' V.defer = '), page = src.slice(at, src.indexOf('\n', at));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const show = (courses) => { const V = {}; new Function('V', 'D', 'cur', 'esc', page)(V, { deferments: [] }, { courses }, esc); return new JSDOM(V.defer()).window.document; };
const c = (code, more = {}) => ({ code, name: 'Course <i>' + code, category: 'Beginner', ...more }), out = { result: { published: true, total: 70 } };
let d = show([c('A', out), c('B', { result: { published: false } }), c('C'), c('E', { deferred: true })]);
assert.deepEqual([...d.querySelectorAll('input')].map((x) => x.value), ['B', 'C'], 'ongoing courses only'); assert.match(d.querySelector('[data-done]').textContent, /^Completed, so it cannot be deferred: Course <i>A \(Beginner\)\.$/); assert.equal(d.querySelector('i'), null, 'names stay text'); assert.ok(d.querySelector('#dgo'));
d = show([c('A', out), c('B', out)]); assert.match(d.body.textContent, /so they cannot be deferred[\s\S]*no ongoing course to defer/); assert.equal(d.querySelector('#dgo, input, select'), null, 'nothing to send');
d = show([c('C')]); assert.equal(d.querySelector('[data-done]'), null);
console.log('PASS only ongoing courses are deferred');
