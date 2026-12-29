// V20.14: Student Hub letterhead with its own settings, and results only when attendance, CA and exams are published.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n'), wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const sql = read('supabase/migrations/104_complete_results_and_exam_marks.sql'), exam = read('supabase/functions/exam-portal/index.ts'), exams = read('frontend/js/pages/exams.js'), letter = read('supabase/functions/student-document/index.ts');

// Helpers of the database are not callable from the browser.
for (const f of ['application_results_ready', 'portal_exam_result_open', 'course_exam_mark']) assert.match(sql, new RegExp('revoke all on function public\\.' + f + '\\([^)]*\\) from public, anon, authenticated'), f);
assert.match(sql, /exam_results_published_complete_check/, 'an incomplete result cannot be published');
assert.match(exam, /withoutScores/); assert.doesNotMatch(exams, /graded_score|graded_max|score_percent/, 'the Exam Portal page never shows a score');
assert.doesNotMatch(letter, /drawText\("AH Consult/, 'the letterhead name comes from the settings');

// Settings > Document letterhead.
const profile = { id: 'lh1', label: 'Official', is_default: true, letterhead_name: 'Student Hub', organisation_name: 'AH Consult Ltd', organisation_tagline: 'Training', postal_address: '1 Road', phone: '+234 803 000 0000, +234 806 000 0000', email: 'a@example.test', website: '', header_alignment: 'left', stationery_style: 'classic_frame', accent_color: 'navy', show_watermark: true, has_logo: true };
async function open({ fail = '', signedIn = true } = {}) {
  const dom = new JSDOM('<main id="root"></main>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }), w = dom.window, log = [], toasts = []; let asked = '', yes = true;
  w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {}; w.confirm = (m) => { asked = m; return yes; };
  w.fetch = async (u, o = {}) => {
    assert.equal(o.headers.Authorization, 'Bearer t'); if (!o.method) return { ok: true, json: async () => ({ identity: profile, profiles: [profile] }), blob: async () => ({}) };
    const b = typeof o.body === 'string' ? JSON.parse(o.body) : { action: 'logo', profile_id: o.body.get('profile_id') }; log.push(b);
    return b.action === fail ? { ok: false, json: async () => ({ error: 'Not possible now.' }) } : { ok: true, json: async () => ({ ok: true, profile_id: 'new1' }) };
  };
  w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/admin/letterhead.js')); w.AHAdminDesigner = { compactLogo: async (f) => f };
  const root = w.document.querySelector('#root'); root.innerHTML = w.AHAdminLetterhead.view((s) => s);
  w.AHAdminLetterhead.mount({ root, C: { SUPABASE_ANON_KEY: 'k' }, fnUrl: (n) => 'https://x.test/' + n, toast: (m) => toasts.push(m), sb: { auth: { getSession: async () => ({ data: { session: signedIn ? { access_token: 't' } : null } }) } } }); await wait();
  const q = (s) => root.querySelector(s); return { w, q, log, toasts, asked: () => asked, say: (v) => { yes = v; }, set: (n, v) => { const e = q('[name=' + n + ']'); e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); }, save: async () => { q('#lhForm').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); } };
}
const word = (t) => t.q('#lhPreview .hub-word').innerHTML;
let t = await open(); assert.equal(word(t), '<span>Student</span> <em>Hub</em>'); assert.equal(t.q('#lhForm').hidden, false); assert.ok(t.q('#lhPreview .dd-classic_frame'), 'the published design is kept');
t.set('letterhead_name', 'My <img src=x> Hub'); assert.equal(t.q('#lhPreview img[src=x]'), null, 'typed text stays text');
for (const [field, value, message] of [['letterhead_name', 'H', /letterhead name/], ['postal_address', ' ', /address/], ['phone2', 'call me', /telephone number/], ['website', 'http://x.test', /https/]]) { const old = t.q('[name=' + field + ']').value; t.set(field, value); await t.save(); assert.match(t.q('#lhErr').textContent, message); t.set(field, old); }
assert.equal(t.log.length, 0); t.say(false); await t.save(); assert.equal(t.log.length, 0, 'Cancel sends nothing'); assert.match(t.asked(), /Documents already issued stay/);
t.say(true); t.set('letterhead_name', 'Student  Hub '); t.set('postal_address', '2 New Road'); t.q('#lhNoLogo').click(); await t.save();
assert.deepEqual(t.log.map((x) => x.action + ':' + x.profile_id), ['save:lh1', 'remove_logo:new1', 'publish:new1']); assert.equal(t.log[0].letterhead_name, 'Student Hub'); assert.equal(t.log[0].postal_address, '2 New Road'); assert.equal(t.log[0].phone, '+234 803 000 0000, +234 806 000 0000', 'two numbers are kept'); assert.equal(t.log[0].stationery_style, 'classic_frame'); assert.equal(t.log[0].organisation_name, 'AH Consult Ltd'); assert.equal(t.toasts.length, 1);
t = await open({ fail: 'publish' }); await t.save(); assert.deepEqual(t.log.map((x) => x.action), ['save', 'publish', 'delete'], 'a copy that could not be published is removed'); assert.match(t.q('#lhErr').textContent, /Not possible now/); assert.equal(t.q('#lhSave').disabled, false); assert.equal(t.toasts.length, 0);
t = await open({ signedIn: false }); assert.match(t.q('#lhState').textContent, /sign in again/); assert.equal(t.q('#lhForm').hidden, true);

// The checklist shown while a result is held says what is recorded, and never a mark.
const f = new JSDOM('', { runScripts: 'outside-only' }).window; f.eval(read('frontend/js/exam-slip.js')); f.eval(read('frontend/js/full-result.js'));
const held = f.AHFullResult.checklist({ courses: [{ code: 'A', name: 'Auto <b>CAD</b>', ready: false, progress: { attendance: true, ca: false, exams: true, published: false }, exams: 27 }] });
assert.match(held, /Attendance: recorded/); assert.match(held, /CA: waiting/); assert.match(held, /Exam: recorded/); assert.match(held, /&lt;b&gt;/); assert.doesNotMatch(held, /27/);
console.log('V20.14 letterhead and complete results: all checks passed');
