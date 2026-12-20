// Behavioural test for frontend/js/passport-photo.js: every passport photo is reduced to 10 KB or less
// (V19.3). Simulated canvas and bitmap; no browser needed. apply.js and the Student Hub Apply window both use it.
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../frontend/js/passport-photo.js', import.meta.url), 'utf8');
const apply = readFileSync(new URL('../../frontend/js/pages/apply.js', import.meta.url), 'utf8');
const win = readFileSync(new URL('../../frontend/js/apply-window.js', import.meta.url), 'utf8');

// Simulated JPEG size: pixels * quality * bytesPerPx.
function env({ w, h, type = 'image/jpeg', size = 2_000_000, bitmapFails = false, bytesPerPx = 0.35 }) {
  const calls = [];
  const ctx = (c) => ({ fillRect() {}, drawImage() {}, set fillStyle(v) {}, set imageSmoothingEnabled(v) {}, set imageSmoothingQuality(v) {},
    getImageData: (x, y, cw, ch) => ({ data: new Uint8ClampedArray(cw * ch * 4) }), putImageData() {} });
  const document = { createElement: () => { const c = { _w: 0, _h: 0, set width(v) { this._w = v; }, get width() { return this._w; }, set height(v) { this._h = v; }, get height() { return this._h; },
    getContext() { return ctx(this); },
    toDataURL(mime, q) { calls.push([this._w, this._h, q]); const bytes = Math.max(1, Math.round(this._w * this._h * q * bytesPerPx)); return 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil(bytes / 3) * 4); },
    toBlob(cb, mime, q) { cb(null); } }; return c; } };
  const window = {};
  window.createImageBitmap = async () => { if (bitmapFails) throw new Error('no'); return { width: w, height: h, close() {} }; };
  const URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  class Image { set src(v) { setTimeout(() => this.onload && this.onload(), 0); } get width() { return w; } get height() { return h; } get naturalWidth() { return w; } get naturalHeight() { return h; } }
  const atob = (s) => Buffer.from(s, 'base64').toString('binary');
  new Function('window', 'document', 'createImageBitmap', 'URL', 'Image', 'atob', 'Blob', src)(window, document, window.createImageBitmap, URL, Image, atob, Blob);
  return { compress: window.AHPassport.compress, calls, file: { type, size, name: 'p.jpg' } };
}
let pass = 0, fail = 0; const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const rejects = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
const MAX = 10 * 1024;

{ const e = env({ w: 4000, h: 3000 }); const b = await e.compress(e.file); ok('large phone photo ends at 10 KB or less (got ' + (b.size / 1024).toFixed(1) + ' KB)', b.size <= MAX); ok('output is image/jpeg', b.type === 'image/jpeg'); ok('keeps the largest clear size (quality >= 0.62)', b.quality >= 0.62); }
{ const e = env({ w: 640, h: 800, bytesPerPx: 0.5 }); const b = await e.compress(e.file); ok('quality/size search converges', b.size <= MAX && e.calls.length > 1); }
{ const e = env({ w: 3000, h: 3000, bytesPerPx: 0.5 }); const b = await e.compress(e.file); ok('heavy image still fits in 10 KB (got ' + (b.size / 1024).toFixed(1) + ' KB)', b.size <= MAX); }
{ const e = env({ w: 400, h: 500, type: 'image/png' }); const b = await e.compress(e.file); ok('PNG accepted and re-encoded as JPEG', b.type === 'image/jpeg'); }
{ const e = env({ w: 800, h: 800, bitmapFails: true }); const b = await e.compress(e.file); ok('falls back to <img> decoding when createImageBitmap fails', b.size > 0); }
{ const e = env({ w: 800, h: 800, type: 'application/pdf' }); ok('PDF rejected with clear message', /JPEG or PNG/.test(await rejects(e.compress(e.file)))); }
{ const e = env({ w: 800, h: 800, size: 20_000_000 }); ok('20 MB input rejected', /too large/.test(await rejects(e.compress(e.file)))); }
{ const e = env({ w: 120, h: 150 }); ok('tiny image rejected', /too small/.test(await rejects(e.compress(e.file)))); }
{ const e = env({ w: 800, h: 800 }); ok('no file gives friendly error', /Choose a passport/.test(await rejects(e.compress(null)))); }
{ const e = env({ w: 2000, h: 2000, bytesPerPx: 400 }); ok('impossible image fails gracefully, not a crash', /could not be reduced to 10 KB/.test(await rejects(e.compress(e.file)))); }
ok('the application page uses the shared 10 KB compressor', /window\.AHPassport\.compress\(file\)/.test(apply));
ok('the Student Hub Apply window uses the shared 10 KB compressor', /AHPassport\.compress\(fl\)/.test(win));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
