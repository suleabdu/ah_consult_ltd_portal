/* =============================================================================
   js/appearance.js  -  personal Appearance settings for every profile.

   Loaded in the <head> of every page so the saved look is applied before the
   page paints (no flash of the wrong theme). On signed-in app pages (Student
   Portal, Tutor Portal, Admin Dashboard, HR Workspace, Exam Portal and the
   applicant area) it adds an "Appearance" button to the header that opens a
   small settings dialog.

   Settings: theme (system / light / dark), text size, contrast, motion, density,
   accent colour and reading font. They are stored in this browser and, when the
   person is signed in, in their account (public.user_preferences via the
   save_my_appearance RPC) so they follow them to other devices.

   Cosmetic only: it never changes permissions, and any failure leaves the page
   with its normal look.
   ============================================================================= */
(function () {
  "use strict";
  var KEY = "ahct_appearance";
  var DEFAULTS = { theme: "system", text: "md", contrast: "normal", motion: "full", density: "comfortable", accent: "brand", font: "default" };
  var CHOICES = {
    theme: [["system", "Match my device"], ["light", "Light"], ["dark", "Dark"]],
    text: [["sm", "Small"], ["md", "Default"], ["lg", "Large"], ["xl", "Extra large"]],
    contrast: [["normal", "Standard"], ["high", "High contrast"]],
    motion: [["full", "Standard"], ["reduced", "Reduce motion"]],
    density: [["comfortable", "Comfortable"], ["compact", "Compact"]],
    accent: [["brand", "AH bronze"], ["blue", "Blue"], ["green", "Green"], ["purple", "Purple"], ["teal", "Teal"], ["rose", "Rose"]],
    font: [["default", "Site font"], ["readable", "Highly readable"], ["lexend", "Easy reading (Lexend)"]]
  };
  var LABELS = { theme: "Theme", text: "Text size", contrast: "Contrast", motion: "Motion", density: "Layout density", accent: "Accent colour", font: "Reading font" };
  var FONTS = { readable: "Atkinson+Hyperlegible:wght@400;700", lexend: "Lexend:wght@300;400;500;700" };
  // Pages where the full theme (dark mode, contrast, accent) is supported.
  var APP_PAGES = /(^|\/)(portal|tutor|admin-dashboard|hr-dashboard|exams|apply)(\.html)?$/i;
  var root = document.documentElement, state = read(), media = null, printing = false;

  function clean(v) {
    var out = {}, k, ok;
    v = v && typeof v === "object" ? v : {};
    for (k in DEFAULTS) {
      ok = CHOICES[k].some(function (c) { return c[0] === v[k]; });
      out[k] = ok ? v[k] : DEFAULTS[k];
    }
    return out;
  }
  function read() {
    try { var raw = JSON.parse(localStorage.getItem(KEY) || "null"); return { v: clean(raw && raw.v), dirty: !!(raw && raw.dirty) }; }
    catch (e) { return { v: clean(null), dirty: false }; }
  }
  function write() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked: settings last for this page only */ } }
  function isApp() { return APP_PAGES.test(location.pathname.replace(/\/+$/, "")) || !!document.querySelector("meta[name='ah-app-page']"); }
  function darkWanted(v) {
    if (v.theme === "dark") return true;
    if (v.theme === "light") return false;
    try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; }
  }
  function loadFont(name) {
    if (!FONTS[name] || document.getElementById("ah-font-" + name)) return;
    var l = document.createElement("link"); l.id = "ah-font-" + name; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=" + FONTS[name] + "&display=swap";
    (document.head || root).appendChild(l);
  }
  function apply() {
    var v = state.v, app = isApp(), dark = !printing && darkWanted(v);
    root.setAttribute("data-ah-text", v.text);
    root.setAttribute("data-ah-motion", v.motion);
    root.setAttribute("data-ah-font", v.font);
    if (v.font !== "default") loadFont(v.font);
    if (app) {
      root.setAttribute("data-ah-app", "");
      root.setAttribute("data-ah-theme", dark ? "dark" : "light");
      root.setAttribute("data-ah-contrast", v.contrast);
      root.setAttribute("data-ah-density", v.density);
      root.setAttribute("data-ah-accent", v.accent);
      root.style.colorScheme = dark ? "dark" : "light";
    }
  }
  apply();
  try {
    media = window.matchMedia("(prefers-color-scheme: dark)");
    var onChange = function () { if (state.v.theme === "system") apply(); };
    if (media.addEventListener) media.addEventListener("change", onChange); else if (media.addListener) media.addListener(onChange);
  } catch (e) { /* older browser: theme follows the saved choice only */ }

  // Paper is white: while a page is being printed the dark theme is off, then it comes back.
  var paper = function (on) { if (printing !== on) { printing = on; apply(); } };
  window.addEventListener("beforeprint", function () { paper(true); }); window.addEventListener("afterprint", function () { paper(false); });
  try { var pm = window.matchMedia("print"), pc = function (e) { paper(e.matches); }; if (pm.addEventListener) pm.addEventListener("change", pc); else if (pm.addListener) pm.addListener(pc); } catch (e) { /* the events above are enough */ }

  // ---- account sync (signed-in people only) --------------------------------
  function session() {
    var C = window.APPLY_CONFIG; if (!C || !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) return null;
    try {
      var ref = new URL(C.SUPABASE_URL).hostname.split(".")[0];
      var raw = JSON.parse(localStorage.getItem("sb-" + ref + "-auth-token") || "null");
      var s = raw && (raw.currentSession || raw);
      if (!s || !s.access_token || (s.expires_at && s.expires_at * 1000 < Date.now() + 5000)) return null;
      return { url: C.SUPABASE_URL, key: C.SUPABASE_ANON_KEY, token: s.access_token };
    } catch (e) { return null; }
  }
  function rpc(name, body) {
    var s = session(); if (!s || !window.fetch) return Promise.reject(new Error("signed out"));
    return fetch(s.url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: s.key, Authorization: "Bearer " + s.token, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { if (!r.ok) throw new Error("rpc failed"); return r.json(); });
  }
  var pushTimer = null;
  function push() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      rpc("save_my_appearance", { p_appearance: state.v }).then(function () { state.dirty = false; write(); }).catch(function () { /* stays dirty; retried on next page */ });
    }, 600);
  }
  function pull() {
    if (state.dirty) { push(); return; }
    rpc("my_appearance").then(function (v) {
      if (v && typeof v === "object" && Object.keys(v).length) { state.v = clean(Object.assign({}, DEFAULTS, v)); write(); apply(); syncDialog(); }
    }).catch(function () { /* signed out or table not deployed yet */ });
  }

  // ---- settings dialog -----------------------------------------------------
  var dialog = null, lastFocus = null;
  function syncDialog() {
    if (!dialog) return;
    Object.keys(CHOICES).forEach(function (k) {
      var input = dialog.querySelector('input[name="ah-ap-' + k + '"][value="' + state.v[k] + '"]'); if (input) input.checked = true;
    });
  }
  function set(k, val) {
    state.v[k] = val; state.v = clean(state.v); state.dirty = !!session(); write(); apply();
    if (state.dirty) push();
  }
  function buildDialog() {
    dialog = document.createElement("div");
    dialog.className = "ah-ap-backdrop"; dialog.hidden = true;
    var groups = Object.keys(CHOICES).filter(function (k) { return isApp() || ["text", "motion", "font"].indexOf(k) >= 0; }).map(function (k) {
      return '<fieldset class="ah-ap-group"><legend>' + LABELS[k] + '</legend><div class="ah-ap-options' + (k === "accent" ? " ah-ap-swatches" : "") + '">' +
        CHOICES[k].map(function (c) {
          return '<label class="ah-ap-option"' + (k === "accent" ? ' data-swatch="' + c[0] + '"' : "") + '><input type="radio" name="ah-ap-' + k + '" value="' + c[0] + '"><span>' + c[1] + "</span></label>";
        }).join("") + "</div></fieldset>";
    }).join("");
    dialog.innerHTML = '<div class="ah-ap-dialog" role="dialog" aria-modal="true" aria-labelledby="ahApTitle"><div class="ah-ap-head"><h2 id="ahApTitle">Appearance</h2><button type="button" class="ah-ap-close" aria-label="Close appearance settings">&times;</button></div>' +
      '<p class="ah-ap-note">These settings only change how the portal looks for you. ' + (session() ? "They are saved to your account and follow you to other devices." : "They are saved in this browser.") + "</p>" +
      groups + '<div class="ah-ap-foot"><button type="button" class="ah-ap-reset">Reset to defaults</button><button type="button" class="ah-ap-done">Done</button></div></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener("change", function (e) {
      var t = e.target; if (t && t.name && t.name.indexOf("ah-ap-") === 0) set(t.name.slice(6), t.value);
    });
    dialog.addEventListener("click", function (e) { if (e.target === dialog) close(); });
    dialog.querySelector(".ah-ap-close").onclick = close;
    dialog.querySelector(".ah-ap-done").onclick = close;
    dialog.querySelector(".ah-ap-reset").onclick = function () { state.v = clean(null); state.dirty = !!session(); write(); apply(); syncDialog(); if (state.dirty) push(); };
    dialog.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.stopPropagation(); close(); }
      if (e.key !== "Tab") return;
      var f = dialog.querySelectorAll("button, input:checked"), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    syncDialog();
  }
  function open() {
    if (!dialog) buildDialog();
    lastFocus = document.activeElement; syncDialog(); dialog.hidden = false;
    var first = dialog.querySelector("input:checked") || dialog.querySelector("button"); if (first) first.focus();
  }
  function close() { if (!dialog) return; dialog.hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  // ---- header button -------------------------------------------------------
  function makeButton(floating) {
    var b = document.createElement("button");
    b.type = "button"; b.className = floating ? "ah-ap-fab" : "ah-ap-btn"; b.setAttribute("data-ah-appearance", "");
    b.setAttribute("aria-label", "Appearance settings"); b.title = "Appearance";
    b.innerHTML = '<span aria-hidden="true">&#9680;</span>' + (floating ? "" : '<span class="ah-ap-btn-text">Appearance</span>');
    b.onclick = open; return b;
  }
  function mountButton() {
    if (!isApp() || !document.body) return;
    var top = document.querySelector("header.top");
    if (top && !top.querySelector("[data-ah-appearance]")) {
      var so = top.querySelector("#so"); var b = makeButton(false);
      if (so && so.parentNode) so.parentNode.insertBefore(b, so); else top.appendChild(b);
      var fab = document.querySelector(".ah-ap-fab"); if (fab) fab.remove();
    } else if (!top) {
      // Sign-in screens: beside the Menu button, else in the page footer, so it never covers text. It floats only when a page has neither.
      var row = document.querySelector(".ln-row"), foot = document.querySelector(".site-footer .wrap"), host = row || foot || document.body;
      var all = document.querySelectorAll("[data-ah-appearance]");
      if (all.length === 1 && all[0].parentNode === host) return;
      [].forEach.call(all, function (x) { x.remove(); });
      host.insertBefore(makeButton(host === document.body), row ? row.querySelector(".ln-btn") : null);
    }
  }
  function start() {
    mountButton();
    if (isApp() && document.body && window.MutationObserver) new MutationObserver(function () { if (!document.querySelector("header.top [data-ah-appearance]")) mountButton(); }).observe(document.body, { childList: true, subtree: true });
    pull();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.AHAppearance = { open: open, get: function () { return clean(state.v); }, set: set, refresh: pull };
})();
