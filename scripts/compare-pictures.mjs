#!/usr/bin/env node
/**
 * Compares two folders of page pictures and says which pages look different (V20.7).
 *   node scripts/compare-pictures.mjs <before> <after> <output>
 * For each changed page the output folder gets one picture: before, after, and the changed parts in red. It only
 * reports; a difference is often intended. Make the pictures with: SHOTS=1 node tests/browser/portals.browser.mjs
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
const [before, after, out] = process.argv.slice(2);
if (!before || !after || !out) { console.error('Usage: compare-pictures.mjs <before> <after> <output>'); process.exit(2); }
mkdirSync(out, { recursive: true });
const names = (d) => readdirSync(d).filter((f) => f.endsWith('.png')), a = names(before), b = new Set(names(after));
let browser; for (const channel of process.env.CI ? [undefined] : ['msedge', 'chrome', undefined]) { try { browser = await chromium.launch(channel ? { channel } : {}); break; } catch (e) { if (!channel) throw e; } }
const page = await browser.newPage(), changed = []; let same = 0;
for (const name of a.filter((f) => b.has(f))) {
  const one = readFileSync(join(before, name)), two = readFileSync(join(after, name));
  if (one.equals(two)) { same++; continue; }
  const r = await page.evaluate(async ([x, y]) => {
    const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); return i; }, [p, q] = [await load(x), await load(y)];
    const w = Math.max(p.width, q.width), h = Math.max(p.height, q.height), px = (i) => { const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); c.drawImage(i, 0, 0); return c.getImageData(0, 0, w, h); };
    const m = px(p), n = px(q), d = new ImageData(w, h); let count = 0, top = h, bottom = 0;
    for (let i = 0; i < m.data.length; i += 4) {
      const off = Math.abs(m.data[i] - n.data[i]) + Math.abs(m.data[i + 1] - n.data[i + 1]) + Math.abs(m.data[i + 2] - n.data[i + 2]) + Math.abs(m.data[i + 3] - n.data[i + 3]), grey = 200 + (n.data[i] >> 3);
      if (off > 48) { count++; const row = (i / 4 / w) | 0; if (row < top) top = row; bottom = row; d.data.set([220, 0, 0, 255], i); } else d.data.set([grey, grey, grey, 255], i);
    }
    const share = count / (w * h); if (share < 0.0002) return { share };
    const c = document.createElement('canvas'); c.width = w * 3 + 40; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, c.width, h); g.drawImage(p, 0, 0); g.drawImage(q, w + 20, 0); g.putImageData(d, w * 2 + 40, 0);
    return { share, top, bottom, png: c.toDataURL('image/png').split(',')[1] };
  }, [one.toString('base64'), two.toString('base64')]);
  if (!r.png) { same++; continue; }
  changed.push({ name, share: r.share, top: r.top, bottom: r.bottom }); writeFileSync(join(out, name), Buffer.from(r.png, 'base64'));
}
await browser.close();
const fresh = [...b].filter((f) => !a.includes(f)), gone = a.filter((f) => !b.has(f));
changed.sort((x, y) => y.share - x.share);
console.log(`${same} pages look the same, ${changed.length} look different, ${fresh.length} new, ${gone.length} gone.`);
for (const x of changed) console.log(`  ${(x.share * 100).toFixed(2).padStart(6)}%  ${x.name}  (rows ${x.top} to ${x.bottom})`);
if (process.env.CI) console.log(`::notice title=Picture comparison::${same} pages look the same, ${changed.length} look different${changed.length ? ': ' + changed.slice(0, 12).map((x) => x.name.replace('.png', '')).join(', ') : ''}. ${fresh.length} new, ${gone.length} gone.`);
