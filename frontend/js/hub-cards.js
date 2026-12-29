/* Hub pages: one card per page in an area (V20.3). Shared by the Admin dashboard and, later, the
   Student and Tutor portals. A card is a real link to the page's own address (#id), so it opens with
   the keyboard, can be opened in a new tab, and keeps deep links working. Icons are simple inline
   drawings (no icon font or download), coloured by the current theme.

   window.AHHub.html({ title, intro, sections: [{ heading?, cards: [{ id, title, text, badge?, badgeLabel?, icon? }] }] })
   window.AHHub.wire(root, go)   // plain clicks call go(id); Ctrl/Cmd/Shift/middle clicks open normally */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // 24x24 line drawings, stroke = currentColor.
  var P = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.4.3 4.2 2 4.8 5.4"/>',
    userPlus: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M19 8v6M16 11h6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    doc: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
    book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H4z"/><path d="M20 4h-6a3 3 0 0 0-1 .2"/><path d="M20 4v13.5h-6.5A2.5 2.5 0 0 0 11 20"/>',
    teacher: '<circle cx="8" cy="7" r="3"/><path d="M2.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><rect x="13" y="4" width="8" height="7" rx="1"/>',
    check: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 12l3 3 5-6"/>',
    folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
    exam: '<path d="M7 3h10v18H7z"/><path d="M10 8h4M10 12h4M10 16h2"/>',
    card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
    bank: '<path d="M3 9l9-5 9 5"/><path d="M5 9v9M10 9v9M14 9v9M19 9v9M3 20h18"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    key: '<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M3 18l6-5 4 3 3-2 5 4"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    sheet: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 7.8-8 9-4.6-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.8z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.4 4.2-6.5 8-6.5s7 2.1 8 6.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'
  };
  function icon(name) {
    return '<svg class="hub-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (P[name] || P.grid) + '</svg>';
  }
  function card(c) {
    var badge = c.badge ? '<span class="hub-badge" aria-label="' + esc(c.badgeLabel || (c.badge + ' waiting')) + '">' + esc(c.badge) + '</span>' : '';
    return '<li><a class="hub-card' + (c.tone === 'danger' ? ' is-danger' : '') + '" href="#' + esc(c.id) + '" data-hub-go="' + esc(c.id) + '">' +
      '<span class="hub-card-icon">' + icon(c.icon) + '</span>' +
      '<span class="hub-card-body"><span class="hub-card-title">' + esc(c.title) + badge + '</span>' +
      (c.text ? '<span class="hub-card-text">' + esc(c.text) + '</span>' : '') + '</span>' +
      '<span class="hub-card-go" aria-hidden="true">›</span></a></li>';
  }
  function html(o) {
    var sections = (o.sections || []).filter(function (s) { return s.cards && s.cards.length; });
    return '<div class="hub"><h1>' + esc(o.title) + '</h1>' + (o.intro ? '<p class="sub hub-intro">' + esc(o.intro) + '</p>' : '') +
      sections.map(function (s, i) {
        var hid = s.heading ? 'hub-sec-' + i : '';
        return '<section class="hub-section"' + (hid ? ' aria-labelledby="' + hid + '"' : ' aria-label="' + esc(o.title) + '"') + '>' +
          (s.heading ? '<h2 class="hub-heading" id="' + hid + '">' + esc(s.heading) + '</h2>' : '') +
          '<ul class="hub-grid" role="list">' + s.cards.map(card).join('') + '</ul></section>';
      }).join('') + '</div>';
  }
  function wire(root, go) {
    if (!root) return;
    root.querySelectorAll('[data-hub-go]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault(); go(a.getAttribute('data-hub-go'));
      });
    });
  }
  window.AHHub = { html: html, wire: wire, icon: icon };
})();
