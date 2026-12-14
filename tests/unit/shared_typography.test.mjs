import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const files=readdirSync('frontend').filter(name=>name.endsWith('.html'));
assert.ok(files.length>10);
for(const file of files){
 const dom=new JSDOM(readFileSync('frontend/'+file,'utf8'));
 const styles=[...dom.window.document.querySelectorAll('link[rel="stylesheet"]')].map(link=>link.getAttribute('href').split('?')[0].replace(/^\//,''));
 assert.ok(styles.includes('css/site-typography.css'),file+' must load shared typography');
 dom.window.close();
}
const css=readFileSync('frontend/css/site-typography.css','utf8');
assert.match(css,/--ah-site-font/);
assert.match(css,/font-size:\s*16px\s*!important/,'mobile form controls remain readable');
console.log('PASS shared typeface and readable mobile form scale across HTML pages');
