import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><main></main>',{runScripts:'outside-only'}),w=dom.window;
w.eval(readFileSync('frontend/js/role-duties.js','utf8'));
const esc=x=>String(x??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const role={duties:'Review <records> safely',dashboard_highlight:'Help <img src=x onerror=alert(1)> colleagues'};
const main=w.document.querySelector('main');main.innerHTML=w.AHRoleDuties.fields(role,esc)+w.AHRoleDuties.highlight(role,esc);
assert.equal(main.querySelector('#roleDuties').value,role.duties);
assert.equal(main.querySelector('#roleDashboardHighlight').value,role.dashboard_highlight);
assert.equal(main.querySelector('.role-duty-highlight img'),null,'profile text must not become executable HTML');
assert.equal(main.querySelector('.role-duty-highlight details p').textContent,role.duties);
main.querySelector('#roleDuties').value='  Manage content  ';main.querySelector('#roleDashboardHighlight').value='  Keep pages current.  ';
const values=w.AHRoleDuties.values(main);assert.equal(values.duties,'Manage content');assert.equal(values.highlight,'Keep pages current.');
assert.equal(w.AHRoleDuties.highlight(null,esc),'');
dom.window.close();
console.log('PASS role guidance remains editable, escaped and independent of access permissions');
