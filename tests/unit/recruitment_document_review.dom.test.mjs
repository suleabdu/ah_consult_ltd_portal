import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><body></body>',{url:'https://example.test/hr-dashboard.html',runScripts:'outside-only'});
const w=dom.window,downloaded=[],revoked=[],anchors=[];
w.URL.createObjectURL=()=>`blob:https://example.test/${downloaded.length}`;
w.URL.revokeObjectURL=url=>revoked.push(url);
w.HTMLAnchorElement.prototype.click=function(){anchors.push({href:this.href,name:this.download});};
const files=[
 {storage_path:'guest/id/cv.pdf',serial:1,job_title_snapshot:'Salesperson',applicant_name_snapshot:'Sulaiman Abdullahi'},
 {storage_path:'guest/id/photo.jpg',serial:2,job_title_snapshot:'Salesperson',applicant_name_snapshot:'Sulaiman Abdullahi'},
 {storage_path:'guest/id/portfolio.docx',serial:3,job_title_snapshot:'Salesperson',applicant_name_snapshot:'Sulaiman Abdullahi'}
];
const sb={from:table=>{assert.equal(table,'recruitment_application_documents');return {select:()=>({eq:(key,id)=>{assert.equal(key,'application_id');assert.equal(id,'app-1');return {order:async()=>({data:files,error:null})}}})}},storage:{from:bucket=>{assert.equal(bucket,'recruitment-applications');return {download:async path=>{downloaded.push(path);return {data:new w.Blob(['file']),error:null}}}}}};
const modal=html=>{const m=w.document.createElement('div');m.innerHTML='<div class="mbox">'+html+'</div>';w.document.body.appendChild(m);return m};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
w.AHDocxText=async()=>'<script>not markup</script>';
w.eval(readFileSync('frontend/js/recruitment-document-review.js','utf8'));
assert.equal(w.AHRecruitmentDocumentReview.filenameFor(files[0]),'SALESPERSON-Sulaiman Abdullahi-001.pdf');
assert.equal(w.AHRecruitmentDocumentReview.filenameFor({...files[0],applicant_name_snapshot:'../A:B'}),'SALESPERSON-.. A B-001.pdf');
w.AHRecruitmentDocumentReview.open({application:{id:'app-1',full_name:'Sulaiman Abdullahi',email:'s@example.test',phone:'1234567',cv_path:files[0].storage_path,passport_path:files[1].storage_path,answers:{q1:files[2].storage_path},question_snapshot:[{id:'q1',kind:'file',prompt:'Portfolio'}]},sb,modal,escape:esc});
await new Promise(r=>setTimeout(r,10));
assert.match(w.document.querySelector('[data-document-list]').textContent,/CV or résumé/);
assert.match(w.document.querySelector('[data-document-list]').textContent,/Passport photograph/);
assert.match(w.document.querySelector('[data-document-list]').textContent,/Portfolio/);
w.document.querySelector('[data-document-index="0"]').click();await new Promise(r=>setTimeout(r,10));
assert.ok(w.document.querySelector('[data-document-body] iframe'));
assert.equal(w.document.querySelector('[data-print]'),null,'document preview does not offer a print button');
assert.equal(downloaded[0],files[0].storage_path);
w.document.querySelector('[data-download]').click();
assert.equal(anchors[0].name,'SALESPERSON-Sulaiman Abdullahi-001.pdf');
w.document.querySelector('[data-document-index="1"]').click();await new Promise(r=>setTimeout(r,10));
assert.ok(w.document.querySelector('[data-document-body] img'));
assert.equal(revoked.length,1);
w.document.querySelector('[data-document-index="2"]').click();await new Promise(r=>setTimeout(r,10));
assert.equal(w.document.querySelector('[data-document-body] pre').textContent,'<script>not markup</script>');
assert.equal(w.document.querySelector('[data-document-body] script'),null);
assert.match(w.document.querySelector('[data-preview-status]').textContent,/Text-only preview/);
w.document.querySelector('[data-close]').click();assert.equal(revoked.length,3);
dom.window.close();
console.log('PASS private recruitment document previews and stable download filenames');
