// The folder the browser tests open: the joined copy, as visitors get it (scripts/combine-pages.mjs), or the source files with JOINED=0.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../../scripts/combine-pages.mjs';
const SOURCE = fileURLToPath(new URL('../../frontend', import.meta.url));
export const FRONT = process.env.JOINED === '0' ? SOURCE : mkdtempSync(join(tmpdir(), 'ah-site-'));
if (FRONT !== SOURCE) { build(SOURCE, FRONT); process.on('exit', () => { try { rmSync(FRONT, { recursive: true, force: true }); } catch { /* removed by the system later */ } }); }
