/* =============================================================================
   js/theme.js  -  applies the settings saved in Admin Dashboard > Website & Branding
   to whatever page loads it: colours, fonts, text size, logo, favicon, hero/side
   photos, service images and the home-page gallery. Load it after js/config.js.
   Uses a one-minute browser cache, so pages stay fast and a change reaches every
   visitor within about a minute. If anything fails the page simply keeps its
   built-in look, so it can never break a page.
   ============================================================================= */
(function () {
  var C = window.APPLY_CONFIG; if (!C || !C.SUPABASE_URL) return;
  var KEY = "ahct_site", S = {}, cache = null;
  var SAFE_FONTS = { "Arial": true, "Montserrat": true, "Roboto": true, "Open Sans": true, "Poppins": true, "Lato": true, "Inter": true, "Nunito": true, "Raleway": true, "Playfair Display": true, "Merriweather": true, "Source Sans 3": true };
  var IMAGE_KEYS = { hero: true, auth: true, training: true, materials: true, printing3d: true, svc_real_estate: true, svc_design: true, svc_construction: true, svc_interior: true, svc_consultancy: true, svc_general: true };
  var own = Object.prototype.hasOwnProperty;
  try { cache = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { cache = null; }
  var plain = function (v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
  var string = function (v, max) { return typeof v === "string" ? v.trim().slice(0, max) : ""; };
  var colour = function (v) { return /^#[0-9a-f]{6}$/i.test(string(v, 7)) ? string(v, 7) : ""; };
  var rgb = function (h) { var m = /^#?([0-9a-f]{6})$/i.exec(h || ""); if (!m) return null; var n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(" "); };
  var font = function (v) { v = string(v, 48); return own.call(SAFE_FONTS, v) ? v : ""; };
  var configuredHost = "";
  try { configuredHost = new URL(String(C.SUPABASE_URL)).hostname.toLowerCase(); } catch (e) { /* configuration validator handles this elsewhere */ }
  function publicUrl(value) {
    var raw = string(value, 2048), url;
    if (!raw) return "";
    if (/^\/(?!\/)/.test(raw) && !/[\\\r\n]/.test(raw)) return raw;
    try {
      url = new URL(raw);
      var sameOrigin = url.origin === window.location.origin && (url.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname));
      var approvedHost = url.hostname.toLowerCase() === configuredHost || url.hostname.toLowerCase() === "lh3.googleusercontent.com";
      return url.protocol === "https:" && !url.username && !url.password && (sameOrigin || approvedHost) ? url.href : "";
    } catch (e) { return ""; }
  }
  function normaliseSettings(raw) {
    raw = plain(raw); var b = plain(raw.branding), im = plain(raw.images), t = plain(raw.theme), l = plain(raw.location), out = { branding: {}, images: {}, theme: {}, location: {}, gallery: [], contacts: null };
    out.branding.org = string(b.org, 160); out.branding.tagline = string(b.tagline, 240); out.branding.programme = string(b.programme, 60); out.branding.logo = publicUrl(b.logo); out.branding.favicon = publicUrl(b.favicon);
    Object.keys(IMAGE_KEYS).forEach(function (key) { var url = publicUrl(im[key]); if (url) out.images[key] = url; });
    out.theme.primary = colour(t.primary); out.theme.primaryDark = colour(t.primaryDark); out.theme.dark = colour(t.dark); out.theme.fontBody = font(t.fontBody); out.theme.fontHeading = font(t.fontHeading);
    out.theme.baseSize = ["13", "14", "15", "16", "18"].indexOf(String(t.baseSize)) >= 0 ? String(t.baseSize) : "";
    out.theme.headingScale = ["0.9", "1", "1.15", "1.3"].indexOf(String(t.headingScale)) >= 0 ? String(t.headingScale) : "";
    ["address", "state", "lga", "city", "published_at"].forEach(function (key) { out.location[key] = string(l[key], key === "published_at" ? 64 : 240); });
    ["lat", "lon"].forEach(function (key) { var n = Number(l[key]), max = key === "lat" ? 90 : 180; if (Number.isFinite(n) && Math.abs(n) <= max) out.location[key] = n; });
    if (raw.contacts && typeof raw.contacts === "object" && !Array.isArray(raw.contacts)) {
      var contacts = raw.contacts;
      out.contacts = { emails: [], phones: [], addresses: [] };
      if (Array.isArray(contacts.emails)) out.contacts.emails = contacts.emails.slice(0, 20).map(function (x) { return string(x, 254); }).filter(function (x) { return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(x); });
      if (Array.isArray(contacts.phones)) out.contacts.phones = contacts.phones.slice(0, 20).map(function (x) { return string(x, 30); }).filter(function (x) { return /^\+?[0-9 ()-]{7,30}$/.test(x) && x.replace(/\D/g, "").length >= 7; });
      if (Array.isArray(contacts.addresses)) out.contacts.addresses = contacts.addresses.slice(0, 20).map(function (x) { return string(x, 240); }).filter(Boolean);
    }
    if (Array.isArray(raw.gallery)) out.gallery = raw.gallery.slice(0, 30).map(function (item) { item = plain(item); return { url: publicUrl(item.url), caption: string(item.caption, 240), alt: string(item.alt, 240) }; }).filter(function (item) { return item.url; });
    return out;
  }
  var gfont = function (f) { return f ? "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(f).replace(/%20/g, "+") + ":wght@300;400;500;700;900&display=swap" : ""; };

  // Buttons use white text on --orange. If the chosen brand colour is too light for that
  // (contrast under 4.5:1), deepen it step by step until white text is readable.
  function readableOnWhite(hex) {
    var lum = function (h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce(function (a, v, i) { return a + v * [0.2126, 0.7152, 0.0722][i]; }, 0); };
    var cur = hex;
    for (var i = 0; i < 20 && 1.05 / (lum(cur) + 0.05) < 4.5; i++) {
      var n = parseInt(cur.slice(1), 16);
      cur = "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) { return ("0" + Math.round(v * 0.94).toString(16)).slice(-2); }).join("");
    }
    return cur;
  }
  // Shared with the admin colour preview, so it shows the button colour visitors will really see.
  window.AHReadableOnWhite = function (hex) { return /^#[0-9a-f]{6}$/i.test(String(hex || "")) ? readableOnWhite(hex) : hex; };
  var themeSheet = null;
  function applyCss(t) {
    if (!t) return;
    var css = ":root{", r;
    if (t.primary) { var btn = readableOnWhite(t.primary); css += "--orange:" + btn + ";--brand:" + btn + ";--btn-bg:" + btn + ";"; if ((r = rgb(t.primary))) css += "--brand-rgb:" + r + ";"; }
    if (t.primaryDark) css += "--orange-d:" + t.primaryDark + ";";
    if (t.dark) { css += "--black:" + t.dark + ";"; if ((r = rgb(t.dark))) css += "--black-rgb:" + r + ";"; }
    if (t.fontBody) css += "--font:'" + t.fontBody + "',Arial,sans-serif;--font-body:'" + t.fontBody + "',Arial,sans-serif;";
    if (t.fontHeading) css += "--font-heading:'" + t.fontHeading + "',Arial,sans-serif;";
    css += "}";
    var tw = !!window.tailwind, base = parseFloat(t.baseSize) || 0, hs = parseFloat(t.headingScale) || 1;
    if (t.fontBody) css += "body{font-family:var(--font-body)!important}";
    if (t.fontHeading) css += "h1,h2,h3,h4,.nav-link{font-family:var(--font-heading)!important}";
    if (base) css += tw ? "html{font-size:" + (base / 14 * 100).toFixed(1) + "%}" : "body{font-size:" + base + "px!important}";
    if (hs !== 1) css += "@supports(zoom:1){h1,h2,h3{zoom:" + hs + "}}";
    // The site policy refuses inline style blocks, so the colours go in a constructed stylesheet (older browsers: a style block).
    if (themeSheet || (document.adoptedStyleSheets && window.CSSStyleSheet && CSSStyleSheet.prototype.replaceSync)) {
      if (!themeSheet) { themeSheet = new CSSStyleSheet(); document.adoptedStyleSheets = [].concat(Array.from(document.adoptedStyleSheets), themeSheet); }
      themeSheet.replaceSync(css);
    } else {
      var st = document.getElementById("theme-css"); if (!st) { st = document.createElement("style"); st.id = "theme-css"; document.head.appendChild(st); }
      st.textContent = css;
    }
    [t.fontHeading, t.fontBody].forEach(function (f) { if (!f || f === "Arial" || document.getElementById("gf-" + f.replace(/\W/g, ""))) return; var l = document.createElement("link"); l.id = "gf-" + f.replace(/\W/g, ""); l.rel = "stylesheet"; l.href = gfont(f); document.head.appendChild(l); });
  }
  function paintContacts(contacts) {
    if (!contacts) return;
    function addEntries(list) {
      [["Email", contacts.emails], ["Phone", contacts.phones], ["Address", contacts.addresses]].forEach(function (entry) {
        entry[1].forEach(function (value) {
          var li = document.createElement("li"), label = document.createElement("small"); label.textContent = entry[0]; li.appendChild(label);
          var item = document.createElement(entry[0] === "Address" ? "span" : "a"); item.textContent = value;
          if (entry[0] === "Email") { item.href = "mailto:" + value; item.dataset.publicContactEntry = ""; }
          if (entry[0] === "Phone") item.href = "tel:" + value.replace(/[^+\d]/g, "");
          li.appendChild(item); list.appendChild(li);
        });
      });
    }
    document.querySelectorAll("#consult .contact-list").forEach(function (list) {
      list.querySelectorAll("li:not(#publicAddressRow)").forEach(function (row) { row.remove(); });
      addEntries(list);
    });
    document.querySelectorAll(".site-footer .foot-grid").forEach(function (grid) {
      var previous = grid.querySelector("[data-public-contact-details]"); if (previous) previous.remove();
      if (!contacts.emails.length && !contacts.phones.length && !contacts.addresses.length) return;
      var section = document.createElement("div"), heading = document.createElement("h2"), list = document.createElement("ul");
      section.dataset.publicContactDetails = ""; section.className = "foot-contact"; heading.textContent = "Contact details"; section.appendChild(heading); addEntries(list); section.appendChild(list); grid.appendChild(section);   // its own full-width row, so phones keep three tidy columns
    });
    document.querySelectorAll('a[href="mailto:ahconsultltd02@gmail.com"]:not([data-public-contact-entry]), a[data-website-contact-email]').forEach(function (a) {
      a.dataset.websiteContactEmail = ""; a.hidden = !contacts.emails.length;
      if (contacts.emails.length) { if (a.textContent.trim().indexOf("@") >= 0) a.textContent = contacts.emails[0]; a.href = "mailto:" + contacts.emails[0]; }
    });
  }
  // The name of the training programme (Settings > Documents), for the dashboards and the Student Hub. Returns safe HTML.
  window.AHProgramme = function () { var s = document.createElement("span"); s.setAttribute("data-programme", ""); s.textContent = (window.SITE && window.SITE.branding && window.SITE.branding.programme) || "AH CAD Training Programs"; return s.outerHTML; };
  function paint() {
    var b = S.branding || {}, im = S.images || {};
    if (b.logo) document.querySelectorAll("img.lg, img[data-slot=logo], .top > img, .hbrand img").forEach(function (i) { i.src = b.logo; i.style.display = ""; });
    if (b.favicon) { var l = document.querySelector("link[rel~=icon]"); if (!l) { l = document.createElement("link"); l.rel = "icon"; document.head.appendChild(l); } l.href = b.favicon; }
    if (b.org) document.querySelectorAll("[data-org]").forEach(function (e) { e.textContent = b.org; });
    if (b.programme) document.querySelectorAll("[data-programme]").forEach(function (e) { e.textContent = b.programme; });
    if (im.training) document.querySelectorAll("img[data-slot=training]").forEach(function(i){i.src=im.training;});
    if (im.hero) document.querySelectorAll("img[data-slot=hero]").forEach(function (i) { i.src = im.hero; });
    if (im.auth) document.querySelectorAll("body.ahds .hero").forEach(function (h) { h.style.backgroundImage = "linear-gradient(180deg,rgba(21,31,40,.55),rgba(21,31,40,.85)),url('" + im.auth + "')"; });
    document.querySelectorAll("[data-img]").forEach(function (card) {
      var u = im[card.getAttribute("data-img")], ex = card.querySelector(":scope > .theme-card-img");
      if (!u) { if (ex) ex.remove(); return; }
      if (!ex) { ex = document.createElement("img"); ex.className = "theme-card-img"; ex.alt = ""; ex.loading = "lazy"; ex.style.cssText = "width:100%;height:150px;object-fit:cover;border-radius:12px;margin-bottom:14px"; card.insertBefore(ex, card.firstChild); }
      ex.src = u;
    });
    paintContacts(S.contacts);
    window.SITE_GALLERY = (S.gallery || []).filter(function (g) { return g && g.url; });
    window.dispatchEvent(new CustomEvent("site-settings", { detail: S }));
  }
  function applyAll(v) { S = normaliseSettings(v); window.SITE = S; applyCss(S.theme); if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint); else paint(); }
  function observeNewFooters() {
    if (!document.body || !window.MutationObserver) return;
    var observer = new MutationObserver(function (changes) {
      var added = changes.some(function (change) { return Array.prototype.some.call(change.addedNodes, function (node) { return node.nodeType === 1 && (node.matches('.site-footer, a[href="mailto:ahconsultltd02@gmail.com"]:not([data-website-contact-email]):not([data-public-contact-entry])') || node.querySelector('.site-footer, a[href="mailto:ahconsultltd02@gmail.com"]:not([data-website-contact-email]):not([data-public-contact-entry])')); }); });
      if (added && S.contacts) paintContacts(S.contacts);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observeNewFooters); else observeNewFooters();
  if (cache && cache.v) applyAll(cache.v);
  if (!cache || Date.now() - cache.t > 60000) {
    fetch(C.SUPABASE_URL + "/rest/v1/site_settings?select=key,value&key=in.(branding,theme,images,location,gallery,contacts)", { headers: { apikey: C.SUPABASE_ANON_KEY } })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { if (!rows.length && !cache) return; var v = {}; rows.forEach(function (r) { v[r.key] = r.value; }); try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), v: v })); } catch (e) { /* storage full or blocked */ } applyAll(v); })
      .catch(function () { /* keep the built-in look */ });
  }
})();
