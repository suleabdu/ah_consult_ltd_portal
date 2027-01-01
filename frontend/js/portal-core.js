/* =============================================================================
   js/portal-core.js  -  shared code for the Student Portal (portal.html) and Tutor Portal (tutor.html)

   SETUP
     1. Put this file in the js folder next to js/config.js and js/theme.js.
     2. The pages load it for you. There is nothing to configure here.
     3. Needs database scripts 009_portals.sql and 010_settings.sql (Supabase SQL Editor).

   WHAT IT DOES: signs the person in (or sends them to the login page), builds the page frame
   (header, side menu, footer), signs them out after 30 minutes of inactivity, and provides small
   helpers (safe text, money, dates, pop-ups, messages).
   ============================================================================= */
(function () {
  var C = window.APPLY_CONFIG;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var naira = function (n) { return "\u20A6" + Number(n || 0).toLocaleString(); };
  var day = function (x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; };
  var dt = function (x) { return x ? new Date(x).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""; };
  function toast(m, e) { var t = document.createElement("div"); t.className = "toast" + (e ? " e" : ""); t.textContent = m; document.body.appendChild(t); setTimeout(function () { t.remove(); }, e ? 7000 : 3500); }
  function modal(html) { var m = document.createElement("div"); m.className = "mdl"; m.innerHTML = '<div class="mbox">' + html + "</div>"; m.addEventListener("click", function (e) { if (e.target === m) m.remove(); }); document.body.appendChild(m); return m; }
  // Grades and their colours come from the administrator's grading rules (js/grading.js).
  var BANDS = function (t, rules) { return window.AHGrading.band(t, rules); };
  var bandPill = function (b) { return '<span class="pill ' + window.AHGrading.tone(b) + '">' + esc(b) + "</span>"; };

  // Saved copies first (js/offline-cache.js): a dashboard opened before in this tab shows at once, then brings itself up
  // to date. The account is checked with the server every time; a changed role or a closed account starts the page again.
  var savedFirst = {
    start: function () { var k = window.AHOfflineCache; if (k && k.prefer) k.prefer(true); },
    stop: function () { var k = window.AHOfflineCache; return !!(k && k.prefer && k.prefer(false)); },
    done: function (o) {
      if (!savedFirst.stop()) return;
      var k = window.AHOfflineCache;
      k.renew(function () { return o.watch ? o.watch.now() : null; }).catch(function () {});
      if (o.staff) savedFirst.check(o.sb, o.staff);
    },
    check: function (sb, was) {
      return sb.from("staff").select("status,role").eq("id", was.id).maybeSingle().then(function (r) {
        if (r.error || (r.data && r.data.status === was.status && r.data.role === was.role)) return;
        window.AHOfflineCache.clear(); location.reload();
      }, function () {});
    }
  };
  // Sign-in gate. role "tutor" additionally needs an approved tutor staff record.
  async function boot(o) {
    var root = document.getElementById("root");
    if (!window.supabase || !C || !C.SUPABASE_URL) { root.innerHTML = '<div class="gate">Setup problem: js/config.js did not load.</div>'; return null; }
    var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY), r = await sb.auth.getSession(), session = r.data.session;
    if (!session) { location.replace(o.loginUrl); return null; }
    if (window.AHLoader) window.AHLoader.stage(1, "Loading your records…");
    var staff = null, begun = null;
    if (o.role === "tutor") {
      var assurance = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assurance.error || (assurance.data.nextLevel === "aal2" && assurance.data.currentLevel !== "aal2")) {
        location.replace(o.loginUrl); return null;
      }
      // The page's own questions go out with this check instead of after it. The database decides what each one
      // may return, and nothing is shown unless the check below passes.
      savedFirst.start();
      if (o.begin) begun = o.begin(sb, session.user);
      var s = await sb.from("staff").select("*").eq("id", session.user.id).maybeSingle(); staff = s.data;
      if (!staff || staff.status !== "approved" || staff.role !== "tutor") {
        try { await sb.auth.signOut({ scope: "local" }); } catch (e) { console.warn("Could not sign out an unapproved tutor session:", e); }
        clearLocalAuthToken();
        location.replace(o.loginUrl);
        return null;
      }
    }
    function clearLocalAuthToken() {
      try { var ref = new URL(C.SUPABASE_URL).hostname.split('.')[0], key = "sb-" + ref + "-auth-token"; [localStorage, sessionStorage].forEach(function (store) { store.removeItem(key); store.removeItem(key + "-code-verifier"); }); } catch (_) { /* Continue to the sign-in screen even when storage is blocked. */ }
    }
    var out = function (expired) {
      try { var pending = sb.auth.signOut({ scope: "local" }); if (pending && typeof pending.catch === "function") pending.catch(function () {}); } catch (_) {}
      clearLocalAuthToken();
      var parts = String(o.loginUrl || "/apply#signin").split("#"), target = parts[0];
      if (expired) target += (target.indexOf("?") > -1 ? "&" : "?") + "expired=1";
      if (parts[1]) target += "#" + parts[1];
      location.replace(target);
    };
    var idle; var bump = function () { clearTimeout(idle); idle = setTimeout(function () { out(true); }, 30 * 60 * 1000); };
    ["click", "keydown", "touchstart", "mousemove"].forEach(function (e) { addEventListener(e, bump, { passive: true }); }); bump();
    return { sb: sb, user: session.user, staff: staff, begun: begun, signOut: out };
  }

  // Page frame + navigation. render(id) returns HTML; wire(id, main) attaches events.
  function shell(o) {
    if (window.AHLoader) window.AHLoader.stage(2, "Arranging your dashboard items…");
    var root = document.getElementById("root"), cur = o.start;
    root.innerHTML = '<header class="top"><button id="burger" type="button" aria-label="Open menu">☰</button><img class="lg" alt="" src="/assets/brand/mark-light.svg?v=2" data-hide-on-error>' + (/HR/.test(o.cap || "") ? '<span class="org" data-org>AH Consult</span>' : '<span class="org">AH Student Hub' + (window.AHProgramme ? "<small>" + window.AHProgramme() + "</small>" : "") + '</span>') + '<span class="sp"></span><span class="me">' + esc(o.who) + '</span><a href="/" style="color:#e3bd7c;text-decoration:none;font-size:12.5px;font-weight:700">Website</a><button id="so" type="button" class="top-signout">Sign out</button></header>' +
      '<div class="shell"><nav id="nav"></nav><main id="main"></main></div>' + (window.AHPortalFooter ? window.AHPortalFooter.html(o.footer || "") : '<footer>&copy; ' + new Date().getFullYear() + " AH Consult Ltd &middot; " + esc(o.footer || "") + "</footer>");
    var nav = document.getElementById("nav"), main = document.getElementById("main");
    // Pages can return the legacy flat list, or grouped entries in the form
    // { label: "Learning", items: [[id, label, icon, badge], ...] }. Keeping
    // the flat-list path makes this navigation upgrade non-breaking for pages
    // that have not yet adopted contextual groups.
    var collapsedGroups = Object.create(null);
    function navGroups() {
      var entries = o.nav() || [];
      if (!entries.length || Array.isArray(entries[0])) return [{ key: "legacy", label: "", items: entries }];
      return entries.map(function (group, index) { return { key: group.key || "group-" + index, label: group.label || "", icon: group.icon || "", intro: group.intro || "", items: Array.isArray(group.items) ? group.items : [] }; }).filter(function (group) { return group.items.length; });
    }
    // V20.3 areas (opt in with o.hubs): each labelled group is one menu entry. A group with two or
    // more pages this person may open gets a hub page of cards at #area-<key> (js/hub-cards.js);
    // a group with one page links straight to it. Page addresses do not change.
    var HUB = o.hubs && window.AHHub ? window.AHHub : null;
    function open(n) { return n[4] !== false; }
    function areaId(g) { return "area-" + g.key; }
    function hubGroups() { return HUB ? navGroups().filter(function (g) { return g.label && g.items.filter(open).length > 1; }) : []; }
    function hubFor(id) { return hubGroups().find(function (g) { return areaId(g) === id; }); }
    function groupOf(id) { return navGroups().find(function (g) { return areaId(g) === id || g.items.some(function (n) { return n[0] === id; }); }); }
    function count(v) { var n = Number(v); return isFinite(n) && n > 0 ? n : 0; }
    function areaButton(g) {
      var items = g.items.filter(open); if (!items.length) return "";
      var target = items.length === 1 ? items[0][0] : areaId(g), on = g.label && (cur === areaId(g) || g.items.some(function (n) { return n[0] === cur; })), total = items.reduce(function (sum, n) { return sum + count(n[3]); }, 0);
      return '<button type="button" data-v="' + esc(target) + '" data-area="' + esc(g.key) + '" class="nav-area' + (on ? " act" : "") + '"' + (on ? ' aria-current="' + (cur === target ? "page" : "true") + '"' : "") + ">" + HUB.icon(g.icon) + "<span>" + esc(g.label) + "</span>" + (total ? '<span class="b" aria-label="' + total + ' to do">' + total + "</span>" : "") + "</button>";
    }
    function hubPage(g) {
      var words = o.badgeWords || {};
      return HUB.html({ title: g.label, intro: g.intro, sections: [{ cards: g.items.filter(open).map(function (n) { var b = count(n[3]); return { id: n[0], title: n[1], text: (o.purpose || {})[n[0]] || "", icon: (o.icons || {})[n[0]], badge: b || "", badgeLabel: b + " " + (words[n[0]] || "to do") }; }) }] });
    }
    function navItems() { return navGroups().reduce(function (all, group) { return all.concat(group.items); }, []); }
    function navButton(n) { return '<button data-v="' + n[0] + '" class="' + (n[0] === cur ? "act" : "") + (n[4] === false ? ' nav-denied' : '') + '"' + (n[4] === false ? ' aria-disabled="true"' : '') + '>' + (n[2] || "") + " " + esc(n[1]) + (n[3] ? '<span class="b">' + n[3] + "</span>" : "") + (n[4] === false ? '<span class="nav-lock" aria-hidden="true">🔒</span>' : '') + "</button>"; }
    function expandActiveGroup(groups) {
      groups.forEach(function (group) {
        if (group.items.some(function (item) { return item[0] === cur; })) collapsedGroups[group.key] = false;
      });
    }
    function paintNav(keepActiveVisible) {
      var groups = navGroups();
      if (keepActiveVisible) expandActiveGroup(groups);
      if (HUB) {
        nav.innerHTML = '<div class="cap">' + esc(o.cap) + '</div><div class="nav-areas">' + groups.map(function (g) { return g.label ? areaButton(g) : g.items.map(function (n) { return areaButton({ key: n[0], label: n[1], icon: (o.icons || {})[n[0]] || "home", items: [n] }); }).join(""); }).join("") + "</div>";
        nav.querySelectorAll("[data-v]").forEach(function (b) { b.onclick = function () { go(b.dataset.v); nav.classList.remove("open"); }; });
        return;
      }
      nav.innerHTML = '<div class="cap">' + esc(o.cap) + "</div>" + groups.map(function (group, i) {
        var groupId = "nav-group-" + i, isCollapsed = group.label && collapsedGroups[group.key] === true;
        var title = group.label ? '<h2 class="nav-group-title"><button class="nav-group-toggle" type="button" id="' + groupId + '" data-group="' + group.key + '" aria-controls="' + groupId + '-items" aria-expanded="' + (!isCollapsed) + '"><span>' + esc(group.label) + '</span><span class="nav-group-chevron" aria-hidden="true">⌄</span></button></h2>' : "";
        return '<section class="nav-group' + (isCollapsed ? ' is-collapsed' : '') + '"' + (group.label ? ' aria-labelledby="' + groupId + '"' : "") + ">" + title + '<div class="nav-group-items" id="' + groupId + '-items"' + (isCollapsed ? ' hidden' : '') + ">" + group.items.map(navButton).join("") + "</div></section>";
      }).join("");
      nav.querySelectorAll("[data-v]").forEach(function (b) { b.onclick = function () { go(b.dataset.v); nav.classList.remove("open"); }; });
      nav.querySelectorAll(".nav-group-toggle").forEach(function (b) { b.onclick = function () { collapsedGroups[b.dataset.group] = b.getAttribute("aria-expanded") === "true"; paintNav(false); }; });
    }
    // "You are here" trail above each page except the first one (Home › Group › Page).
    function crumbs() {
      if (cur === o.start) return "";
      var hub = hubFor(cur), homeItem = navItems().find(function (n) { return n[0] === o.start; }), homeLink = '<li><a href="#' + o.start + '" data-crumb="' + o.start + '">' + esc(homeItem ? homeItem[1] : "Home") + "</a></li>";
      if (hub) return '<div class="crumbs" role="navigation" aria-label="You are here"><ol>' + homeLink + '<li><span aria-current="page">' + esc(hub.label) + "</span></li></ol></div>";
      if (HUB) {
        var g = groupOf(cur), it = navItems().find(function (n) { return n[0] === cur; });
        if (!it) return "";
        var mid = g && g.label && g.label !== it[1] ? "<li>" + (hubFor(areaId(g)) ? '<a href="#' + areaId(g) + '" data-crumb="' + areaId(g) + '">' + esc(g.label) + "</a>" : esc(g.label)) + "</li>" : "";
        return '<div class="crumbs" role="navigation" aria-label="You are here"><ol>' + homeLink + mid + '<li><span aria-current="page">' + esc(it[1]) + "</span></li></ol></div>";
      }
      var grp = navGroups().find(function (g) { return g.items.some(function (n) { return n[0] === cur; }); }), item = navItems().find(function (n) { return n[0] === cur; }), home = navItems().find(function (n) { return n[0] === o.start; });
      if (!item) return "";
      return '<div class="crumbs" role="navigation" aria-label="You are here"><ol><li><a href="#' + o.start + '" data-crumb="' + o.start + '">' + esc(home ? home[1] : "Home") + "</a></li>" + (grp && grp.label ? "<li>" + esc(grp.label) + "</li>" : "") + '<li><span aria-current="page">' + esc(item[1]) + "</span></li></ol></div>";
    }
    function paint() {
      var html;
      var hub = hubFor(cur);
      try { html = hub ? hubPage(hub) : o.render(cur); } catch (e) { console.error(e); html = '<h1>This page could not open</h1><p class="sub">Please go back to Home and try again. If it keeps happening, contact support.</p>'; }
      main.innerHTML = crumbs() + html; if (hub) HUB.wire(main, go); else o.wire(cur, main);
      // The calendar dates for this role, inside the Coming up card (js/academic-calendar.js).
      if (o.calendar && window.AHCalendar) window.AHCalendar.notice({ sb: o.calendar.sb, role: o.calendar.role, empty: o.calendar.empty, into: main.querySelector("[data-cal-note]"), onOpen: o.calendar.view ? function () { go(o.calendar.view); } : null });
      main.querySelectorAll("[data-crumb]").forEach(function (c) { c.onclick = function (e) { if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(c.dataset.crumb); }; });
    }
    // Each page change is added to the browser history, so the Back button returns to the
    // previous page instead of leaving the portal.
    function go(id, fromHistory) { var entries = navItems(), selected = entries.find(function (n) { return n[0] === id; }); if (selected && selected[4] === false) { toast('You do not have permission to access this area. Contact your administrator.', true); return; } var first = entries.find(function (n) { return n[4] !== false; }); var before = cur; cur = selected || hubFor(id) ? id : (first ? first[0] : o.start); paintNav(true); paint(); window.scrollTo(0, 0); if (!fromHistory && window.history && history.pushState && (before !== cur || location.hash !== "#" + cur)) { try { history.pushState({ pc: cur }, "", "#" + cur); } catch (e) { /* history unavailable */ } } }
    window.addEventListener("popstate", function () { var h = location.hash.replace("#", ""); go(h || o.start, true); });
    (function () { var h = location.hash.replace("#", ""), ok = h && (navItems().some(function (n) { return n[0] === h && n[4] !== false; }) || !!hubFor(h)); if (ok) cur = h; try { history.replaceState({ pc: cur }, "", "#" + cur); } catch (e) { /* ignore */ } })();
    document.getElementById("burger").onclick = function () { nav.classList.toggle("open"); };
    document.getElementById("so").onclick = function () { o.signOut(); };
    window.PCgo = go; paintNav(true); paint();
    // quiet(): repaint the current view in place after a background refresh (no scroll jump,
    // open sections kept). Used by autoRefresh below.
    function quiet() {
      var repaint = function () { paintNav(false); paint(); };
      if (window.AHRefresh) window.AHRefresh.preserve(main, repaint); else repaint();
    }
    return { go: go, refresh: function () { go(cur); }, quiet: quiet, current: function () { return cur; }, main: main };
  }

  // Background refresh for a dashboard: reloads its data every couple of minutes (and when the
  // tab comes back into view), and repaints the open view only if the data changed and the
  // person is not busy. Views that manage their own live data (e.g. the Exam Portal) are skipped.
  function autoRefresh(o) {
    if (!window.AHRefresh || !o || !o.ui) return null;
    return window.AHRefresh.watch({
      name: o.name || "dashboard", every: o.every || 120000, minGap: o.minGap || 30000,
      root: function () { return o.ui.main; },
      run: async function () {
        var before = window.AHRefresh.fingerprint(o.snapshot());
        await o.load();
        if (window.AHRefresh.fingerprint(o.snapshot()) === before) return false;
        if ((o.skip || []).indexOf(o.ui.current()) > -1) return false;
        if (!window.AHRefresh.idle(o.ui.main)) return false;
        o.ui.quiet(); return true;
      }
    });
  }
  window.PC = { esc: esc, naira: naira, day: day, dt: dt, toast: toast, modal: modal, boot: boot, savedFirst: savedFirst, shell: shell, autoRefresh: autoRefresh, band: BANDS, bandPill: bandPill };
})();
