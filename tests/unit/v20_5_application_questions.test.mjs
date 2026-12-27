// V20.5: editable application questions - the shared fields, both forms, the staff page and the export.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const dom = new JSDOM('<div id="r"></div>', { runScripts: 'outside-only' }), w = dom.window; w.eval(read('frontend/js/application-questions.js'));
const Q = w.AHQuestions, root = w.document.querySelector('#r'), O = { prefix: 'p_', err: 'e_', field: 'f', wide: 'wide', errClass: 'err' }, J = (x) => JSON.parse(JSON.stringify(x));
const def = { version: 3, core: { surname: { label: 'Family <i>name</i>', help: 'Help' } }, questions: [
  { id: 'q_aaaaaa', type: 'one', label: 'Pick "one"', options: ['A&B', 'C'], step: 'about', required: true, categories: [], courses: [] },
  { id: 'q_bbbbbb', type: 'many', label: 'Several', options: ['X', 'Y'], step: 'contact', required: true, categories: ['Beginner'], courses: [] },
  { id: 'q_cccccc', type: 'number', label: 'Years', step: 'about', categories: [], courses: ['R1'] },
  { id: 'q_dddddd', type: 'date', label: 'Start', step: 'photo', categories: [], courses: [] },
  { id: 'q_eeeeee', type: 'short', label: 'Hidden', step: 'about', on: false, categories: [], courses: [] }] };

// Without published questions, or if they cannot be read, the form is the standard one.
await Q.load({ rpc: async () => { throw new Error('offline'); } }); assert.equal(Q.word('surname', 'Surname'), 'Surname'); assert.equal(Q.ask('', []).length, 0);
assert.deepEqual(J(await Q.save({ rpc: () => assert.fail('nothing to save') }, { id: 'a' }, [], {})), []);
await Q.load({ rpc: async (n) => (assert.equal(n, 'application_form_get'), { data: def }) });
assert.equal(Q.word('surname', 'Surname'), 'Family &lt;i&gt;name&lt;/i&gt;', 'wording is shown as text'); assert.equal(Q.word('dob', 'Date of birth'), 'Date of birth');

const ids = (step, courses) => Q.ask(step, courses).map((q) => q.id).join();
assert.equal(ids('', []), 'q_aaaaaa,q_dddddd'); assert.equal(ids('contact', [{ code: 'Z', category: 'Beginner' }]), 'q_bbbbbb'); assert.equal(ids('about', [{ code: 'R1', category: 'Other' }]), 'q_aaaaaa,q_cccccc');

const list = def.questions.slice(0, 4); root.innerHTML = Q.html(list, { q_aaaaaa: 'A&B', q_bbbbbb: ['Y'], q_cccccc: 4 }, O);
assert.deepEqual(J(Q.read(root, list, O, { old: 'kept' })), { old: 'kept', q_aaaaaa: 'A&B', q_bbbbbb: ['Y'], q_cccccc: '4', q_dddddd: '' });
for (const q of list) assert.ok(root.querySelector('#e_' + q.id) && root.querySelector('#p_' + q.id), q.id + ' has a field and a message');
assert.deepEqual(Object.keys(Q.errors(list, {})), ['q_aaaaaa', 'q_bbbbbb'], 'only required answers are asked for');
assert.deepEqual(Object.keys(Q.errors(list, { q_aaaaaa: 'Gone', q_bbbbbb: ['X'], q_cccccc: 'x' })), ['q_aaaaaa', 'q_cccccc'], 'an old choice and a wrong number are pointed out');
assert.equal(Q.text({ type: 'date', value: '2027-01-05' }), '5 January 2027'); assert.equal(Q.text({ type: 'many', value: ['X', 'Y'] }), 'X, Y');
let sent; const rpc = async (n, a) => { sent = [n, a]; return { data: [{ id: 'q_aaaaaa' }] }; };
await Q.save({ rpc }, { id: 'app' }, [{ code: 'C1', category: 'Other' }], { q_aaaaaa: 'C', q_bbbbbb: ['X'], q_dddddd: '' });
assert.deepEqual(J(sent), ['save_application_answers', { p_app: 'app', p_version: 3, p_courses: ['C1'], p_answers: { q_aaaaaa: 'C' } }], 'only answers for the chosen courses are sent');
console.log('PASS shared application questions');

// Both forms load the helper first and store answers before the applicant reaches payment.
for (const [page, script] of [['apply.html', '/js/pages/apply.js'], ['student-hub.html', '/js/apply-window.js'], ['admin-dashboard.html', '/js/admin/application-questions.js']]) { const h = read('frontend/' + page), at = h.indexOf('/js/application-questions.js'); assert.ok(at > 0 && at < h.indexOf(script), page + ' loads the helper first'); assert.match(h, /css\/application-questions\.css/); }
const dash = read('frontend/js/pages/admin-dashboard.js'), apps = read('frontend/js/admin/applications.js'), ed = read('frontend/js/admin/application-questions.js'), sql = read('supabase/migrations/094_application_questions.sql');
assert.match(dash, /\['appQuestions','Application questions',\(\)=>isAdmin\|\|\(me\.role==='registrar'&&can\('adm'\)\)\]/, 'administrators and registrars only');
assert.match(read('frontend/js/admin/student-list.js'), /extra\.forEach\(\(label,id\)=>cols\.push/, 'the export has a column for each added question'); assert.match(apps, /kv\(esc\(x\.label\),answer\(x\)\)/, 'the wording is escaped in the record');
const words = /\\m\((password[^)]*)\)\\M/.exec(sql)[1]; assert.ok(ed.includes('(' + words + ')'), 'the page and the database refuse the same words');
console.log('PASS application questions: pages, permission and export');
