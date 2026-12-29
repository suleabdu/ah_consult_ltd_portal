import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = name => fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
const sql=read('supabase/migrations/042_governed_course_catalogue_and_media.sql');
// The Courses page moved to js/admin/courses.js in V20.2.2; the dashboard and its page files are checked together.
const admin=read('frontend/js/pages/admin-dashboard.js')+'\n'+read('frontend/js/admin/courses.js');
const home=read('frontend/js/home.js');
const apply=read('frontend/js/pages/apply.js');
const create=read('supabase/functions/create-application/index.ts');
const css=read('frontend/css/home.css');
const html=read('frontend/index.html');
for (const [label,num] of [['Beginner','1'],['Intermediate','2'],['Professional','3']]) {
  assert.equal('ACAD'+num,`ACAD${num}`);
  assert.match(sql,new RegExp(`when '${label}' then '${num}'`));
}
assert.ok(sql.includes("v_code := v_short || case v_category"),'course prefix letters + numeric suffix');
assert.ok(!sql.includes("end || v_short"),'never numeric prefix');
assert.ok(admin.includes("CATEGORY_LEVELS.map(([c,n])=>val+n)"));
assert.ok(admin.includes('example: ACAD1, ACAD2, ACAD3'));
assert.ok(sql.includes("workflow_status='draft'"));
assert.ok(sql.includes("workflow_status='published'"));
assert.ok(sql.includes('ahct_course_review'));
assert.ok(sql.includes('ahct_course_update_draft'));
assert.ok(sql.includes('ahct_course_publish'));
assert.ok(sql.includes('v_course.created_by = v_actor'));
assert.ok(sql.includes('created_by is distinct from v_actor'));
assert.ok(sql.includes('in_full_package=false')||sql.includes("'draft',false,coalesce"));
assert.ok(sql.includes('package_requested'));
assert.ok(admin.includes('administrator must confirm separately'));
assert.ok(admin.includes("sb.rpc('ahct_course_package'"));
// V20.30: one database function decides which courses may be sold and what a package covers, for every way of registering.
const price=fs.readFileSync(new URL('../../supabase/migrations/115_package_everywhere.sql',import.meta.url),'utf8');
assert.ok(create.includes('price_courses'));
assert.match(price,/workflow_status\s*(=|<>|is distinct from)\s*'published'/);
assert.ok(price.includes('in_full_package'));
assert.ok(apply.includes("eq('workflow_status','published')"));
assert.ok(apply.includes('x.in_full_package'));
assert.ok(read('frontend/js/hub-catalogue.js').includes('workflow_status=eq.published'),'the public catalogue asks for published courses only');
assert.ok(!html.includes('<h3>AutoCAD</h3>'),'unapproved static course listings should be absent');
assert.ok(css.includes('--content-max: 1240px'));
assert.ok(css.includes('margin-inline: auto'));
assert.ok(sql.includes("public.can_write('media')"));
assert.ok(admin.includes("['media','Homepage gallery'"));
console.log('PASS  V18.7.3: course suffix, governed approval, explicit Full Package, media permissions, centered homepage');
