import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><body><div id="root"></div></body>',{url:'https://example.test',runScripts:'outside-only'});
const w=dom.window; w.scrollTo=()=>{}; w.eval(readFileSync('frontend/js/portal-core.js','utf8'));
const rendered=[];
w.PC.shell({cap:'Workspace',who:'Example',footer:'',start:'home',signOut:()=>{},
 nav:()=>[{label:'Overview',items:[['home','Home','']]},{label:'Governance',items:[['team','Team','',null,true],['roles','Roles','',null,false]]}],
 render:id=>{rendered.push(id);return '<h1>'+id+'</h1>'},wire:()=>{}});
const locked=w.document.querySelector('[data-v="roles"]');assert.equal(locked.getAttribute('aria-disabled'),'true');
locked.click();assert.deepEqual(rendered,['home']);assert.match(w.document.querySelector('.toast').textContent,/do not have permission/i);
w.document.querySelector('[data-v="team"]').click();assert.deepEqual(rendered,['home','team']);
dom.window.close();
console.log('PASS unavailable sidebar tabs explain access without opening their views');
