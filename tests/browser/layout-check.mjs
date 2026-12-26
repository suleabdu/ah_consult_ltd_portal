/**
 * V20.10 layout check, run inside the page by the portal and public page tests. Returns a list of problems:
 *   squeezed   text wrapped into a near-vertical column (three or more lines of only a few letters)
 *   broken     an ordinary word split over two lines
 *   cut off    an item past the edge of the screen, or a button wider than the space it has
 *   sideways   on phones, a table that has to be scrolled sideways instead of turning into cards
 *   small      text under 11px (document previews are pictures of a page, so they are left out)
 * Boxes that scroll sideways on purpose (for example the filter strip in the Exam Portal) are allowed.
 */
export const layoutProblems = () => {
  const vw = document.documentElement.clientWidth, found = new Set(), range = document.createRange();
  const where = (e) => { const s = []; for (let p = e, i = 0; i < 3 && p && p !== document.body; i++, p = p.parentElement) s.unshift(p.tagName.toLowerCase() + (p.id ? '#' + p.id : '') + (typeof p.className === 'string' && p.className ? '.' + p.className.trim().split(/\s+/)[0] : '')); return s.join('>'); };
  const add = (kind, e, detail) => found.add(`${kind}: ${where(e)} (${String(detail).trim().slice(0, 50)})`);
  const inScroller = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; } return false; };
  const lineCount = () => new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
  for (const e of document.body.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|OPTION|BR|NOSCRIPT)$/.test(e.tagName) || e.closest('svg,.dd-page,[aria-hidden=true]')) continue;
    const c = getComputedStyle(e), b = e.getBoundingClientRect();
    if (c.visibility === 'hidden' || c.display === 'none' || c.opacity === '0' || b.width < 2 || b.height < 2 || !e.checkVisibility()) continue; // a closed menu is measured when it is opened
    if (c.position !== 'fixed' && (b.right > vw + 2 || b.left < -2) && !inScroller(e)) add('cut off', e, `${Math.round(b.left)} to ${Math.round(b.right)} on a ${vw} screen`);
    if (/^(BUTTON|TD|LABEL)$/.test(e.tagName) && c.overflowX === 'visible' && c.display !== 'inline' && e.scrollWidth > e.clientWidth + 3) add('cut off', e, e.innerText);
    if (vw < 700 && /auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 2 && e.querySelector(':scope > table')) add('sideways', e, `${e.scrollWidth} in ${e.clientWidth}`);
    for (const n of e.childNodes) {
      const t = n.nodeType === 3 ? n.data.trim() : ''; if (!t) continue;
      if (parseFloat(c.fontSize) < 11) add('small', e, `${c.fontSize} ${t}`);
      range.selectNodeContents(n); const lines = lineCount(); if (lines < 2) continue;
      if (lines >= 3 && t.length / lines < 9) add('squeezed', e, `${lines} lines: ${t}`);
      for (const w of n.data.matchAll(/[\p{L}\p{N}]{3,}/gu)) {
        if (/[^\p{L}\p{N}]\S|\S{25}/u.test((t.split(/\s+/).find((x) => x.includes(w[0])) || '').replace(/^\P{L}+/u, ''))) continue; // addresses, codes and very long words may wrap
        range.setStart(n, w.index); range.setEnd(n, w.index + w[0].length); if (lineCount() > 1) { add('broken', e, w[0]); break; }
      }
    }
  }
  return [...found];
};

/**
 * V20.12 readable text check, run inside the page. Every visible piece of text is measured against what is really
 * behind it, fading (opacity) included. Returns grey, black or light text fainter than `min` to 1. Coloured text, and
 * white text on a coloured button or label, needs 4.5 to 1 (WCAG AA). Switched-off buttons, and the large bold orange of the letterhead name, are allowed 3 to 1 (AA for large text); pictures of pages and text over photographs are left out.
 */
export const faintText = ({ min = 7, scope = 'body' } = {}) => {
  const found = new Map(), cache = new Map(), cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); cv.canvas.width = cv.canvas.height = 1;
  const rgba = (s) => { if (cache.has(s)) return cache.get(s); cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = [...cv.getImageData(0, 0, 1, 1).data], v = [d[0], d[1], d[2], d[3] / 255]; cache.set(s, v); return v; };
  const over = (a, b) => { const k = a[3]; return [0, 1, 2].map((i) => a[i] * k + b[i] * (1 - k)).concat(1); };
  const lum = (c) => { const f = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const root = document.querySelector(scope); if (!root) return ['nothing to check: ' + scope];
  for (const e of root.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|OPTION|NOSCRIPT|IFRAME)$/.test(e.tagName) || e.closest('svg,.dd-page,[aria-hidden=true],.sr-only')) continue;
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !/checkbox|radio|range|color|file|hidden/.test(e.type), text = field ? (e.value || e.placeholder || '') : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ').trim();
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    const c = getComputedStyle(e), b = e.getBoundingClientRect(); if (c.visibility === 'hidden' || b.width < 2 || b.height < 2) continue;
    const layers = []; let fade = 1, photo = false;
    for (let p = e; p; p = p.parentElement) {
      const s = getComputedStyle(p); fade *= Number(s.opacity); if (/url\(/.test(s.backgroundImage)) photo = true;
      const stops = s.backgroundImage.match(/(rgba?|color)\([^)]*\)/g); if (stops && !photo) layers.push(stops.map(rgba)); layers.push([rgba(s.backgroundColor)]);
      if (stops ? stops.every((x) => rgba(x)[3] === 1) : rgba(s.backgroundColor)[3] === 1) break;
    }
    if (photo || fade < 0.05) continue;
    let backs = [[255, 255, 255, 1]]; if (document.documentElement.style.colorScheme === 'dark') backs = [[15, 17, 21, 1]];
    for (const l of layers.reverse()) backs = l.flatMap((x) => backs.map((y) => over(x, y))).slice(0, 12);
    const ink = rgba(field && !e.value ? getComputedStyle(e, '::placeholder').color : c.webkitTextFillColor || c.color), worst = Math.min(...backs.map((y) => ratio(over([ink[0], ink[1], ink[2], ink[3] * fade], y), y)));
    const off = e.closest(':disabled,[aria-disabled=true]'), spread = (x) => Math.max(...x.slice(0, 3)) - Math.min(...x.slice(0, 3)), colour = spread(ink) > 40 || (Math.min(...ink.slice(0, 3)) > 244 && backs.some((y) => spread(y) > 40)), need = off || (e.closest('.hub-word') && parseFloat(c.fontSize) >= 18.6 && c.fontWeight >= 700) ? 3 : colour || (field && !e.value) ? Math.min(min, 4.5) : min;
    if (worst < need - 0.05) { const id = e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' in ' + (e.parentElement?.className || e.parentElement?.id || e.parentElement?.tagName); if (!found.has(id)) found.set(id, `${id} ${worst.toFixed(1)} (${text.slice(0, 30)})`); }
  }
  return [...found.values()];
};
