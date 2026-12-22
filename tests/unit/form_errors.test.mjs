// V20.4: messages next to the fields, shared by the two student application forms (js/form-errors.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const w = new JSDOM('<form><input id="a" aria-describedby="help"><p id="help">Help</p><p id="ea"></p><input id="b"><p id="eb"></p><input id="file" type="file"><p id="ef"></p></form>', { runScripts: 'outside-only' }).window, d = w.document, $ = s => d.querySelector(s);
w.eval(read('frontend/js/form-errors.js'));
const input = { a: 'a', b: 'b', photo: 'file' }, box = { a: 'ea', b: 'eb', photo: 'ef' };
const errors = () => { const e = {}; if ($('#b').value.length < 3) e.b = 'Too short'; if (!$('#a').value) e.a = 'Enter A'; e.photo = 'Add a photo'; return e; };
const f = w.AHFormErrors.bind({ root: $('form'), errors, input: k => $('#' + input[k]), message: k => $('#' + box[k]) });
const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true })), type = (el, v) => { el.value = v; fire(el, 'input'); };

fire($('#a'), 'focusout'); assert.equal($('#ea').textContent, '', 'passing through an untouched field shows nothing');
type($('#b'), 'x'); assert.equal($('#eb').textContent, '', 'no message while typing'); fire($('#b'), 'focusout'); assert.equal($('#eb').textContent, 'Too short', 'a mistake shows when the field is left'); assert.equal($('#ea').textContent, '', 'other fields are left alone');
type($('#b'), 'xyz'); assert.equal($('#eb').textContent, '', 'it goes away once fixed'); assert.ok(!$('#b').hasAttribute('aria-invalid') && !$('#b').hasAttribute('aria-describedby') && !$('#b').classList.contains('bad'));
type($('#b'), ''); f.show(errors()); assert.equal(d.activeElement.id, 'a', 'moves to the first message on the page, whatever order they were checked in');
assert.equal($('#a').getAttribute('aria-describedby'), 'help ea', 'the help text stays linked'); assert.equal($('#a').getAttribute('aria-invalid'), 'true'); assert.equal($('#ef').textContent, 'Add a photo');
type($('#a'), 'ok'); assert.equal($('#ea').textContent, ''); assert.equal($('#a').getAttribute('aria-describedby'), 'help'); assert.equal($('#eb').textContent, 'Too short', 'unfixed messages stay');
f.set('photo', '<b>Too big</b>'); assert.equal($('#ef').textContent, '<b>Too big</b>'); assert.equal($('#ef').children.length, 0, 'messages are plain text'); f.clear(); assert.equal(d.querySelectorAll('.bad').length, 0);

for (const [page, script] of [['apply.html', '/js/pages/apply.js'], ['student-hub.html', '/js/apply-window.js']]) { const h = read('frontend/' + page), at = h.indexOf('/js/form-errors.js'); assert.ok(at > 0 && at < h.indexOf(script), page + ' loads the helper before the form'); }
const apply = read('frontend/js/pages/apply.js'), win = read('frontend/js/apply-window.js');
for (const s of [apply, win]) { assert.match(s, /Enter your date of birth\./); assert.match(s, /Applicants must be at least 16 years old/); assert.match(s, /AHFormErrors\.bind/); }
assert.match(apply, /typeof local\.whatsappConsent==='boolean'/, 'the WhatsApp tick is remembered'); assert.doesNotMatch(win, /(session|local)Storage[^\n]*aw_pw/, 'the password is never stored');
assert.match(read('.github/workflows/ci.yml'), /npm run test:forms/, 'GitHub checks both forms in a browser');
console.log('PASS application form messages');
