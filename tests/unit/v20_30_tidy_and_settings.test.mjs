// V20.30: what the office types or uploads is stored one way, both online forms and Add a student sell the package the same way, and Settings is one clear page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tidyBirthDate, tidyEmail, tidyGender, tidyIntake, tidyPhone } from '../../supabase/functions/_shared/tidy.ts';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const now = new Date('2026-12-28T00:00:00Z');
for (const t of ['21st September 2001', '21 Sep 2001', '21/09/2001', '21-9-01', '2001-09-21', 'September 21, 2001', '37155', ' 21\u00a0Sept 2001 ']) assert.deepEqual(tidyBirthDate(t, now), { value: '2001-09-21' }, t);
for (const t of ['31/02/2001', '09/21/2001', 'soon', '21/09/2030', '01/01/1890', '01/01/2015']) assert.ok(tidyBirthDate(t, now).problem, t + ' is refused');
assert.ok(tidyBirthDate('01/01/1940', now).check); assert.deepEqual(tidyBirthDate('', now), { value: '' });
for (const t of ['0801 234 5678', '8012345678', '+234 (0)801-234-5678', '2348012345678', '002348012345678']) assert.deepEqual(tidyPhone(t), { value: '08012345678' }, t);
assert.equal(tidyPhone('+44 7911 123456').value, '+447911123456'); assert.ok(tidyPhone('8.01E+10').problem); assert.ok(tidyPhone('12').problem); assert.ok(tidyPhone('0123456789').check);
assert.deepEqual(tidyEmail(' Ada.B @Example.COM '), { value: 'ada.b@example.com' }); assert.match(tidyEmail('a@gmial.com').check, /gmail\.com/); assert.equal(tidyEmail('a@gmial.com').value, 'a@gmial.com', 'a likely mistake is never changed'); assert.ok(tidyEmail('a@b').problem);
assert.equal(tidyGender('m.').value, 'Male'); assert.ok(tidyGender('x').problem);
const intakes = [{ id: 'a', label: 'September 2026' }, { id: 'b', label: 'January Intake', opens_at: '2026-11-01', closes_at: '2027-02-28' }, { id: 'c', label: 'October 2026' }];
for (const [t, id] of [['september', 'a'], ['Sept 2026', 'a'], ['09/2026', 'a'], ['SEPTEMBER 2026', 'a'], ['Jan 2027', 'b'], ['january', 'b'], ['oct', 'c']]) assert.equal(tidyIntake(t, intakes).intake?.id, id, t);
assert.ok(tidyIntake('Sept 2027', intakes).problem); assert.match(tidyIntake('sept', [...intakes, { id: 'd', label: 'September 2027' }]).problem, /could be September 2026 or September 2027/, 'never guessed');

const aw = read('frontend/js/apply-window.js'), page = read('frontend/js/pages/apply.js'), add = read('frontend/js/admin/add-student.js');
for (const f of [aw, page]) { assert.match(f, /extraCodes:/); assert.match(f, /officeChoice/); } assert.match(add, /extra:pack\(\)\?extra\(\):\[\]/);
const dash = read('frontend/js/pages/admin-dashboard.js'), groups = dash.match(/sections:\[\['People & access'[\s\S]*?\]\]\]\}/)[0];
assert.deepEqual([...groups.matchAll(/\['([^']+)',\[/g)].map((m) => m[1]), ['People & access', 'Results & documents', 'Public website', 'Messages & system care', 'Old records & deletion']); assert.match(groups, /'danger'\]\]\]\}$/, 'permanent deletion comes last');
for (const id of ['grading', 'docTemplates', 'backups']) assert.match(dash, new RegExp(' V\\.' + id + '='), id + ' is a page of its own');
assert.doesNotMatch(read('frontend/js/admin/website.js') + read('frontend/js/admin/health.js'), /AHAdminLetterhead|AHAdminGrading|AHBackup/);
assert.match(read('supabase/migrations/114_backup_download.sql'), /admin-dashboard#backups/);
console.log('PASS tidied student details, package in every form, Settings cards');
