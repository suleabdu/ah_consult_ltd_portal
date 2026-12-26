// V20.16: the CBT exam screen, and the staff form for pictures, mixed options and late answers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const page = read('frontend/js/pages/exams.js'), html = read('frontend/exams.html'), edge = read('supabase/functions/exam-portal/index.ts');
assert.ok(html.indexOf('/js/exam-cbt.js') > 0 && html.indexOf('/js/exam-cbt.js') < html.indexOf('/js/pages/exams.js'));
// A second exam in the same tab must be able to save and submit.
assert.match(page, /function renderPaper\(\) \{[\s\S]{0,260}submitting = false; finalCheck = false; dirty = false; leaveScreen\(\);/);
// Time ending while offline sends the answers instead of dropping them.
assert.match(page, /e\.code === "TIME_UP" \|\| \(e\.code === "SESSION_ENDED"[^\n]*submit\(true\); return;/);
// The private place of a picture never reaches the candidate.
assert.match(edge, /qs\.map\(\(\{ image_path, \.\.\.q \}\)/);

const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/' }), w = dom.window, d = w.document;
w.scrollBy = () => {}; w.requestAnimationFrame = (f) => f(); w.Element.prototype.scrollIntoView = () => {};
w.eval(read('frontend/js/exam-cbt.js'));
const C = w.AHExamCbt, arr = (x) => [...x];
assert.deepEqual(arr(C.order({ options: ['a', 'b', 'c'], option_order: [2, 0, 1] })), [2, 0, 1]);
for (const bad of [[2, 0], [0, 0, 1], [0, 1, 9], null]) assert.deepEqual(arr(C.order({ options: ['a', 'b', 'c'], option_order: bad })), [0, 1, 2], 'a broken order never hides an option');
const box = d.createElement('div'); box.innerHTML = C.optionsHtml({ id: 'q"<', kind: 'single', options: ['<b>x</b>', 'y'], option_order: [1, 0] }, 0, 0);
assert.deepEqual([...box.querySelectorAll('input')].map((i) => [i.value, i.checked]), [['1', false], ['0', true]]); assert.equal(box.querySelector('b b'), null);
const P = C.sample(); assert.deepEqual({ ...C.practiceScore(P, { p1: 1, p2: [2, 0], p3: 1, p4: ' 4 ' }) }, { right: 3, of: 4 });

// The staff form.
const E = { id: '11111111-1111-4111-8111-111111111111', title: 'Plans', status: 'draft', duration_minutes: 60, created_by: 'u1', exam_mode: 'online', intake_id: 'i1', shuffle_options: true, layout: 'single', late_minutes: 10, allowed_file_types: ['pdf'], max_file_mb: 10 };
const Q = [{ id: 'q1', kind: 'single', prompt: 'Which room?', options: ['A', 'B'], correct: [1], marks: 2, position: 1, image_path: E.id + '/a.png', image_alt: 'A plan' }];
const A = [{ id: 'a1', candidate_id: 'c1', attempt_no: 1, status: 'submitted', submitted_at: new Date().toISOString(), auto_submitted: true, answers: { q1: 1 }, auto_scores: { q1: 2 }, manual_scores: {}, max_score: 2, final_score: 2, question_order: ['q1'], late_sync: { at: '', seconds: 240, changed: 1, before: { q1: 0 } }, proctor_events: [] }];
let attempts = []; const log = [];
const query = (t) => { const o = {}; ['select', 'order', 'limit', 'in', 'is', 'eq'].forEach((k) => { o[k] = () => o; }); let one = false; o.single = () => { one = true; return o; };
  ['update', 'insert'].forEach((k) => { o[k] = (v) => { log.push([k, t, v]); return o; }; });
  o.then = (f) => f({ data: t === 'portal_exams' ? (one ? E : [E]) : t === 'portal_exam_questions' ? Q : t === 'portal_exam_candidates' ? [{ id: 'c1', full_name: 'Ada', email: 'a@x.test', candidate_ref: 'A1' }] : t === 'portal_exam_attempts' ? attempts : t === 'intakes' ? [{ id: 'i1', label: 'Jan' }] : [], error: null }); return o; };
const files = { upload: async (p) => { log.push(['upload', p]); return { error: null }; }, remove: async (p) => { log.push(['remove', p[0]]); return {}; }, createSignedUrls: async (l) => ({ data: l.map((path) => ({ path, signedUrl: 'https://pic.test/' + path })) }) };
const sb = { from: query, rpc: async () => ({ data: null, error: null }), storage: { from: () => files } }, said = [], root = d.getElementById('r'), wait = () => new Promise((r) => setTimeout(r, 40));
w.eval(read('frontend/js/exam-manager.js'));
w.AHExamManager.aim({ userId: 'u1', mode: 'tutor' }, { exam: E.id }); w.AHExamManager.mount({ userId: 'u1', mode: 'tutor', root, sb, toast: (m) => said.push(m), courses: [] }); await wait(); await wait();
const f = root.querySelector('[data-details]'); assert.ok(f, 'the exam opens on its details'); assert.equal(f.elements.layout.value, 'single'); assert.ok(f.elements.shuffle_options.checked); assert.equal(f.elements.late_minutes.value, '10');
f.elements.layout.value = 'all'; f.elements.late_minutes.value = '15'; f.elements.shuffle_options.checked = false; f.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait();
const saved = log.find((x) => x[0] === 'update' && x[1] === 'portal_exams')[2]; assert.deepEqual([saved.layout, saved.late_minutes, saved.shuffle_options], ['all', 15, false]);
root.querySelector('[data-tab="questions"]').click(); await wait(); assert.equal(root.querySelector('.xm-pic img').getAttribute('src'), 'https://pic.test/' + Q[0].image_path);
root.querySelector('[data-editq]').click(); const g = root.querySelector('[data-qform]'); assert.ok(!g.querySelector('[data-show="order"]').hidden);
const pick = (file) => Object.defineProperty(g.elements.image, 'files', { value: [file], configurable: true });
pick({ type: 'image/gif', size: 10 }); g.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); assert.match(said.at(-1), /PNG, JPG or WebP/);
pick({ type: 'image/png', size: 4e6 }); g.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); assert.match(said.at(-1), /smaller than 3 MB/); assert.ok(!log.some((x) => x[0] === 'upload'));
pick({ type: 'image/png', size: 4e4 }); g.elements.keep_order.checked = true; g.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait();
const q = log.filter((x) => x[1] === 'portal_exam_questions').pop()[2], up = log.find((x) => x[0] === 'upload')[1];
assert.ok(up.startsWith(E.id + '/') && up.endsWith('.png') && q.image_path === up && q.keep_order === true && q.image_alt === 'A plan'); assert.equal(log.find((x) => x[0] === 'remove')[1], Q[0].image_path, 'the replaced picture is removed');
// The marker is told which answers arrived late.
attempts = A; E.status = 'closed'; w.AHExamManager.aim({ userId: 'u1', mode: 'tutor' }, { exam: E.id }); root.innerHTML = ''; w.AHExamManager.mount({ userId: 'u1', mode: 'tutor', root, sb, toast: () => {}, courses: [] }); await wait(); await wait(); await wait();
root.querySelector('[data-tab="submissions"]').click(); await wait(); const m = root.querySelector('[data-mark],[data-open-mark],[data-review]') || [...root.querySelectorAll('button')].find((b) => /^(Mark|Review)/.test(b.textContent.trim())); m.click(); await wait();
assert.match(root.querySelector('.xm-late').textContent, /1 answer arrived 4 minutes after time/); assert.match(root.querySelector('.xm-mq').textContent, /Arrived late/);
w.close(); console.log('V20.16 CBT exam screen tests: passed');
