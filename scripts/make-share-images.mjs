/* Draws the pictures shown when a page is shared on WhatsApp, Facebook, LinkedIn or X.
 * Uses only the logo, the existing photograph and the service drawings in frontend/assets/brand.
 * Run:  node scripts/make-share-images.mjs        Writes: frontend/assets/share/*.jpg (1200 x 630) */
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'frontend', 'assets');
const data = (f, type) => `data:${type};base64,${readFileSync(join(ROOT, 'brand', f)).toString('base64')}`;
const logo = data('logo-full.svg', 'image/svg+xml'), hub = data('hub-logo-full.svg', 'image/svg+xml'), photo = data('hero-default.jpg', 'image/jpeg');
const art = (n) => data(`art-${n}.svg`, 'image/svg+xml');
const CARDS = {
  home: ['AH Consult Ltd', 'Design with purpose. <b>Build with clarity.</b>', 'Architecture, construction, interior design and business consultancy', photo],
  'student-hub': ['AH Student Hub', 'Practical learning. <b>Real possibilities.</b>', 'Hands-on courses from Beginner to Professional level', photo],
  architecture: ['AH Consult Ltd', 'Architectural design', 'Thoughtful planning, functional layouts and clear presentations', art('architecture')],
  construction: ['AH Consult Ltd', 'Construction consultancy', 'Guidance for construction planning, coordination and delivery', art('construction')],
  interior: ['AH Consult Ltd', 'Interior design', 'Layouts and finishes planned around function and comfort', art('interior')],
  consultancy: ['AH Consult Ltd', 'Business consultancy', 'Advisory support tailored to your needs and priorities', art('consultancy')],
  careers: ['AH Consult Ltd', 'Careers at<br><b>AH Consult</b>', 'See our open positions and apply online', art('architecture')],
};
const page = ([name, title, text, pic]) => `<!doctype html><style>
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;display:grid;grid-template-columns:600px 600px;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#151f28}
.t{padding:52px 44px 48px 60px;display:flex;flex-direction:column;border-left:14px solid #945f08}.t img{width:400px;margin-left:-6px}
small{font-size:26px;font-weight:700;color:#724e10;margin-top:auto}h1{font-size:62px;line-height:1.08;letter-spacing:-1.5px;margin:14px 0 20px}h1 b{color:#945f08;font-weight:700}p{font-size:29px;line-height:1.35;color:#4a4a4a}
.p{background:#151f28 url("${pic}") center/100% auto no-repeat}
.w{display:block}.w .p{height:372px;background-size:cover;background-position:50% 47%}.w .t{height:258px;padding:0 48px 0 44px;flex-direction:row;align-items:center;gap:40px}.w .t img{width:330px;margin:0}.w h1{font-size:38px;margin:4px 0 10px}.w p{font-size:22px}.w small{margin:0}</style>${pic === photo ? `<body class="w"><div class="p"></div><div class="t"><img src="${name === 'AH Student Hub' ? hub : logo}"><div>` : `<body><div class="t"><img src="${logo}">`}<small>${name}</small><h1>${title}</h1><p>${text}</p>${pic === photo ? '</div></div>' : '</div><div class="p"></div>'}`;

mkdirSync(join(ROOT, 'share'), { recursive: true });
let browser;
for (const o of [{}, { channel: 'msedge' }, { channel: 'chrome' }]) { try { browser = await chromium.launch(o); break; } catch { /* try the next browser */ } }
if (!browser) { console.error('No browser found. Run: npx playwright install chromium'); process.exit(1); }
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [key, card] of Object.entries(CARDS)) {
  await tab.setContent(page(card), { waitUntil: 'load' });
  const out = join(ROOT, 'share', `${key}.jpg`);
  await tab.screenshot({ path: out, type: 'jpeg', quality: 86 });
  console.log(`${key}.jpg ${Math.round(statSync(out).size / 1024)} KB`);
}
await browser.close();
