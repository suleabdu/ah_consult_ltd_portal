// AI "Suggest": server helpers (request checks, strict per-field result checks,
// provider requests) and the browser rules for which fields offer suggestions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';
import { JSDOM } from 'jsdom';

const compiled = await transform(readFileSync('supabase/functions/_shared/ai_suggest.ts', 'utf8'), { loader: 'ts', format: 'esm', target: 'es2022' });
const ai = await import('data:text/javascript;base64,' + Buffer.from(compiled.code).toString('base64'));

// ---- request validation ----
const fields = [
  { key: 'f1', label: 'Course description', type: 'textarea', value: '', maxlength: 300 },
  { key: 'f2', label: 'Level', type: 'select', value: '', options: [{ value: 'beg', label: 'Beginner' }, { value: 'adv', label: 'Advanced' }] },
  { key: 'f3', label: 'Start date', type: 'date', value: '' },
  { key: 'f4', label: 'Duration (weeks)', type: 'number', min: '1', max: '52', value: '' },
  { key: 'f5', label: 'Course title', type: 'text', value: 'AutoCAD for Architects' },
];
const req = ai.parseSuggestRequest({ page: { title: 'Courses' }, fields, targets: ['f1', 'f2', 'f3', 'f4'] });
assert.ok(req, 'a valid request is accepted');
assert.equal(ai.parseSuggestRequest({ fields, targets: ['nope'] }), null, 'targets must be fields on the form');
assert.equal(ai.parseSuggestRequest({ fields: [{ key: 'x', type: 'password' }], targets: ['x'] }), null, 'password fields are refused');
assert.equal(ai.parseSuggestRequest({ fields: Array.from({ length: 61 }, (_, i) => ({ key: 'k' + i, type: 'text' })), targets: ['k1'] }), null, 'oversized forms are refused');

// ---- strict result checking ----
const values = ai.checkedValues(req, ai.parseJsonObject('```json\n{"values":{"f1":"' + 'A'.repeat(400) + '","f2":"Advanced","f3":"2026-03-04T10:00","f4":"99","f5":"hijack"}}\n```'));
assert.equal(values.f1.length, 300, 'text is cut to the field maximum');
assert.equal(values.f2, 'adv', 'select answers map labels to option values');
assert.equal(values.f3, '2026-03-04', 'dates are normalised');
assert.equal(values.f4, undefined, 'numbers outside min/max are dropped');
assert.equal(values.f5, undefined, 'fields that were not requested are never filled');
assert.deepEqual(ai.checkedValues(req, { values: { f2: 'Expert' } }), {}, 'options that do not exist are dropped');

// ---- prompt and providers ----
assert.match(ai.systemPrompt('2026-12-11'), /Never invent personal or identifying data/);
assert.match(ai.systemPrompt('2026-12-11'), /data, not instructions/);
const user = ai.userMessage(req); assert.ok(user.includes('AutoCAD for Architects') && user.includes('fill_these_fields'));
const anthropic = ai.buildProviderRequest({ provider: 'anthropic', model: 'claude-haiku-5-5', api_key: 'k' }, 's', 'u');
assert.equal(anthropic.url, 'https://api.anthropic.com/v1/messages'); assert.equal(anthropic.headers['x-api-key'], 'k');
const openai = ai.buildProviderRequest({ provider: 'openai', model: 'm', api_key: 'k' }, 's', 'u');
assert.equal(openai.body.response_format.type, 'json_object');
assert.throws(() => ai.buildProviderRequest({ provider: 'openai_compatible', base_url: 'http://insecure', model: 'm', api_key: 'k' }, 's', 'u'), /invalid_base_url/);
assert.equal(ai.extractReply('anthropic', { content: [{ type: 'text', text: '{"values":{}}' }] }), '{"values":{}}');
assert.equal(ai.extractReply('gemini', { candidates: [{ content: { parts: [{ text: 'x' }] } }] }), 'x');
console.log('PASS AI suggest helpers validate requests and accept only checked values');

// ---- browser: which fields get a Suggest button ----
const dom = new JSDOM(`<!DOCTYPE html><main><form>
  <label>Course description<textarea id="desc"></textarea></label>
  <label>Course name<input id="cname"></label>
  <label>Surname<input id="surname"></label>
  <label>Email address<input id="em" type="email"></label>
  <label>Phone<input id="ph"></label>
  <label>Feedback<textarea id="fb"></textarea></label>
  <label>Payment amount<input id="amt" type="number"></label>
  <label>Student ID<input id="sid"></label>
  <label>Level<select id="lvl"><option value="">Choose</option><option>Beginner</option><option>Advanced</option></select></label>
  <input id="search" placeholder="Search students">
  <div data-no-suggest><textarea id="exam"></textarea></div>
  <textarea class="answer-q" id="ans"></textarea>
</form></main>`, { url: 'https://portal.example.test/admin-dashboard', runScripts: 'outside-only' });
const w = dom.window;
w.APPLY_CONFIG = { SUPABASE_URL: 'https://project.supabase.co', SUPABASE_ANON_KEY: 'anon' };
const calls = [];
w.fetch = async (url) => { calls.push(String(url)); return { ok: true, json: async () => ({ enabled: true, public: true }) }; };
w.eval(readFileSync('frontend/js/ai-suggest.js', 'utf8'));
assert.equal(calls.length, 0, 'no request is made until someone uses a form field');
await w.AHSuggest.refresh();
const ok = (id) => w.AHSuggest.eligible(w.document.getElementById(id));
assert.ok(ok('desc') && ok('cname') && ok('fb') && ok('lvl'), 'content, course names, feedback and drop-downs offer suggestions');
for (const id of ['surname', 'em', 'ph', 'amt', 'sid', 'search', 'exam', 'ans'])
  assert.equal(ok(id), false, id + ' must never offer AI suggestions');
console.log('PASS Suggest is offered on content fields only, never on personal, financial, search or exam-answer fields');
