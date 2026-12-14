/* js/activity-log.js - the Activity log in Reports (admin and HR dashboards), V19.3.
   Shows the 10 most recent records, filtered by type, date range and a search box, with
   "Show 10 more". Uses the read-only audit_search function (migration 089); if that is not
   deployed yet it falls back to audit_center (latest 500) and filters in the browser.
     AHActivityLog.mount(box, sb)   draw the filters and the list into box
     AHActivityLog.cards(rows)      HTML cards for the Home dashboard (latest few records) */
(function () {
  "use strict";
  var PAGE = 10;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var words = function (a) { a = String(a || "").replace(/[_.]+/g, " ").trim(); return a ? a.charAt(0).toUpperCase() + a.slice(1) : "Activity"; };
  var when = function (x) { return x ? new Date(x).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
  var dayStart = function (d, end) { return d ? new Date(d + (end ? "T23:59:59.999" : "T00:00:00")).toISOString() : null; };

  function row(x) {
    return '<li class="al-row"><div class="al-main"><b class="al-action">' + esc(words(x.action)) + "</b>" +
      (x.target ? '<span class="al-target">' + esc(x.target) + "</span>" : "") +
      (x.note ? '<span class="al-note">' + esc(x.note) + "</span>" : "") + "</div>" +
      '<div class="al-meta"><span>' + esc(x.actor_name || "System") + "</span><time datetime=\"" + esc(x.created_at) + "\">" + esc(when(x.created_at)) + "</time></div></li>";
  }
  function cards(rows, n) {
    rows = (rows || []).slice(0, n || 6);
    if (!rows.length) return '<p class="sub">No activity recorded yet.</p>';
    return '<div class="al-cards">' + rows.map(function (x) {
      return '<article class="al-card"><span class="al-card-type">' + esc(words(x.action)) + "</span>" +
        (x.target ? '<b class="al-card-target">' + esc(x.target) + "</b>" : "") +
        '<span class="al-card-meta">' + esc(x.actor_name || "System") + " · " + esc(when(x.created_at)) + "</span></article>";
    }).join("") + "</div>";
  }

  // The latest page (no filters) is kept in memory, so the log appears at once on a later
  // visit and updates quietly when the newest records arrive.
  var LAST = null;
  function mount(box, sb) {
    if (!box || !sb) return;
    var uid = "al" + Math.random().toString(36).slice(2, 7), shown = 0, fallback = null, timer = 0, seq = 0;
    box.innerHTML =
      '<form class="al-filters" role="search" aria-label="Filter the activity log" onsubmit="return false">' +
      '<label class="al-f al-search"><span>Search</span><input type="search" id="' + uid + 'q" placeholder="Name, action, record or note" autocomplete="off" maxlength="120"></label>' +
      '<label class="al-f"><span>Type</span><select id="' + uid + 'a"><option value="">All types</option></select></label>' +
      '<label class="al-f"><span>From</span><input type="date" id="' + uid + 'f"></label>' +
      '<label class="al-f"><span>To</span><input type="date" id="' + uid + 't"></label>' +
      '<button type="button" class="btn g s al-clear" id="' + uid + 'c">Clear filters</button></form>' +
      '<p class="al-count" id="' + uid + 'n" role="status" aria-live="polite">Loading activity…</p>' +
      '<ul class="al-list" id="' + uid + 'l"></ul>' +
      '<div class="al-more-row"><button type="button" class="btn g" id="' + uid + 'm" hidden>Show 10 more</button></div>';
    var $ = function (k) { return document.getElementById(uid + k); };
    var q = $("q"), a = $("a"), f = $("f"), t = $("t"), list = $("l"), count = $("n"), more = $("m");
    var actionsLoaded = false;
    function fillActions(actions) {
      if (actionsLoaded || !actions || !actions.length) return; actionsLoaded = true;
      a.insertAdjacentHTML("beforeend", actions.map(function (x) { return '<option value="' + esc(x) + '">' + esc(words(x)) + "</option>"; }).join(""));
    }
    function filters() { return { q: q.value.trim(), a: a.value || null, f: dayStart(f.value, false), t: dayStart(t.value, true) }; }
    function local(p, off) {
      var hits = fallback.filter(function (x) {
        if (p.a && x.action !== p.a) return false;
        if (p.f && x.created_at < p.f) return false;
        if (p.t && x.created_at > p.t) return false;
        return !p.q || [x.actor_name, x.action, x.target, x.note].join(" ").toLowerCase().indexOf(p.q.toLowerCase()) >= 0;
      });
      return { total: hits.length, rows: hits.slice(off, off + PAGE) };
    }
    function fetchPage(p, off) {
      if (fallback) return Promise.resolve(local(p, off));
      return sb.rpc("audit_search", { p_query: p.q || null, p_action: p.a, p_from: p.f, p_to: p.t, p_limit: PAGE, p_offset: off }).then(function (r) {
        if (!r.error) { fillActions(r.data && r.data.actions); if (r.data && r.data.actions) LAST = Object.assign({}, LAST, { actions: r.data.actions }); return r.data || { total: 0, rows: [] }; }
        if (!/audit_search|function|schema cache/i.test(r.error.message || "")) throw r.error;
        // Not deployed yet: use the latest 500 records and filter here.
        return sb.rpc("audit_center", { p_action: null, p_limit: 500 }).then(function (r2) {
          if (r2.error) throw r2.error;
          fallback = (r2.data || []).slice().sort(function (x, y) { return String(y.created_at).localeCompare(String(x.created_at)); });
          fillActions(Array.from(new Set(fallback.map(function (x) { return x.action; }).filter(Boolean))).sort());
          return local(p, off);
        });
      });
    }
    function load(append) {
      var my = ++seq, p = filters(), off = append ? shown : 0, plain = !append && !p.q && !p.a && !p.f && !p.t;
      if (p.f && p.t && p.f > p.t) { count.textContent = "The From date is after the To date."; list.innerHTML = ""; more.hidden = true; return; }
      if (plain && LAST && LAST.page) { if (LAST.actions) fillActions(LAST.actions); draw(LAST.page, p, false, 0); }
      else if (!append) count.textContent = "Loading activity…";
      more.disabled = true;
      fetchPage(p, off).then(function (d) {
        if (my !== seq) return;
        if (plain) { var same = LAST && LAST.page && JSON.stringify(LAST.page) === JSON.stringify(d); LAST = Object.assign({}, LAST, { page: d }); if (same) { more.disabled = false; return; } }
        draw(d, p, append, off);
      }).catch(function (e) { if (my !== seq) return; if (plain && LAST && LAST.page) { more.disabled = false; return; } count.textContent = (e && e.message) || "The activity log could not be loaded."; more.disabled = false; });
    }
    function draw(d, p, append, off) {
        var rows = d.rows || [], total = Number(d.total) || 0;
        if (append) list.insertAdjacentHTML("beforeend", rows.map(row).join("")); else list.innerHTML = rows.map(row).join("");
        shown = off + rows.length;
        var filtered = p.q || p.a || p.f || p.t;
        count.textContent = total ? "Showing " + shown + " of " + total + (filtered ? " matching records" : " records") + (shown <= PAGE && !filtered ? " (most recent first)" : "") + "."
          : filtered ? "No records match these filters." : "No activity recorded yet.";
        more.hidden = shown >= total; more.disabled = false;
    }
    q.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { load(false); }, 300); });
    [a, f, t].forEach(function (el) { el.addEventListener("change", function () { load(false); }); });
    $("c").onclick = function () { q.value = ""; a.value = ""; f.value = ""; t.value = ""; load(false); };
    more.onclick = function () { load(true); };
    load(false);
  }
  window.AHActivityLog = { mount: mount, cards: cards };
})();
