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
    if (c.visibility === 'hidden' || c.display === 'none' || c.opacity === '0' || b.width < 2 || b.height < 2) continue;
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
