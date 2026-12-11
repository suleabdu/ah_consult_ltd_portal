/* =============================================================================
   js/ai-suggest.js  -  "✦ Suggest" for form fields on every page.

   When a super administrator has connected an AI provider (Admin Dashboard >
   Communications & AI settings), a small Suggest chip appears beside the field
   a person is working in (text, long text, number, date/time, link and drop-down
   fields). Clicking it sends the page context and the form's other fields to the
   ai-suggest Edge Function, which returns a checked value that is filled in for
   the person to review. "Fill empty" fills every empty field in the same form.
   Keyboard: Alt+Shift+S suggests for the focused field.

   Never offered for: passwords, email, phone, file and search fields, names,
   IDs, bank/payment details, grades, scores and money, or exam/assignment
   answers (anything inside [data-no-suggest]). Personal values from those
   fields are never sent to the AI service.
   ============================================================================= */
(function () {
  "use strict";
  var C = window.APPLY_CONFIG; if (!C || !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY || !window.fetch) return;
  var STATUS_KEY = "ahct_ai_status";
  var TYPES = { text: 1, number: 1, date: 1, "datetime-local": 1, time: 1, url: 1, month: 1 };
  var SENSITIVE = /\bpass(word|code)s?\b|\bpin\b|\botp\b|\btoken\b|\bsecret\b|api[\s_-]?key|e-?mail|\bphone|\bmobile\b|whats ?app|\btel\b|surname|(first|last|middle|full|other|maiden|given|family|your|student|candidate|applicant|staff|father|mother|guardian|kin)['’]?s?[\s_-]*names?\b|^\s*names?\s*\*?\s*$|\b(student|staff|candidate|employee)[\s_-]*(id|no|number)\b|\bmatric|reg(istration)?[\s_.-]*(no|number)\b|\bnin\b|\bbvn\b|passport|national[\s_-]*id|account[\s_-]*(no|number|name)|\bbank\b|sort[\s_-]*code|\biban\b|\bswift\b|\bcard\b|\bcvv\b|\bexpiry\b|birth|\bdob\b|\bage\b|\bgender\b|\bsex\b|religion|next[\s_-]*of[\s_-]*kin|guardian|\baddress(es)?\b|signature|captcha|\bsearch|\bfilter|\bfind\b|lookup|\bpayments?\b|\bamounts?\b|\bprices?\b|\bfees?\b|naira|\bbalance\b|refund|salary|\bscores?\b|\bgrades?\b|attendance|\bca\b|\bresults?\b/i;
  var BLOCKED = '[data-no-suggest],.ah-ap-backdrop,.answer-q,.main-answer,[data-q],[data-qfile],[name^="q_"],.ex-answer,#globalSearch,.sc,[data-k]';
  var status = null, chip = null, current = null, hideTimer = null, uid = 0, busy = false;

  // ---- configuration status ------------------------------------------------
  function session() {
    try {
      var ref = new URL(C.SUPABASE_URL).hostname.split(".")[0];
      var raw = JSON.parse(localStorage.getItem("sb-" + ref + "-auth-token") || "null"), s = raw && (raw.currentSession || raw);
      return s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 5000) ? s.access_token : null;
    } catch (e) { return null; }
  }
  function loadStatus() {
    try { var c = JSON.parse(sessionStorage.getItem(STATUS_KEY) || "null"); if (c && Date.now() - c.t < 300000) return Promise.resolve(c.v); } catch (e) { /* ignore */ }
    return fetch(C.SUPABASE_URL + "/rest/v1/rpc/ai_suggest_status", { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.ok ? r.json() : { enabled: false }; })
      .then(function (v) { v = v && typeof v === "object" ? v : { enabled: false }; try { sessionStorage.setItem(STATUS_KEY, JSON.stringify({ t: Date.now(), v: v })); } catch (e) { /* ignore */ } return v; })
      .catch(function () { return { enabled: false }; });
  }
  function available() { return status && status.enabled === true && (status.public === true || !!session()); }

  // ---- field discovery -----------------------------------------------------
  function labelOf(el) {
    var t = el.getAttribute("aria-label") || "";
    if (!t && el.id) { try { var l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t = l.textContent; } catch (e) { /* ignore */ } }
    if (!t) { var wrap = el.closest("label"); if (wrap) { var copy = wrap.cloneNode(true); copy.querySelectorAll("select,option,input,textarea,button").forEach(function (n) { n.remove(); }); t = copy.textContent; } }
    if (!t) { var prev = el.previousElementSibling; if (prev && /^(LABEL|SPAN|SMALL|B|STRONG|H4|H5)$/.test(prev.tagName) && prev.textContent.length < 120) t = prev.textContent; }
    if (!t) t = el.getAttribute("placeholder") || el.getAttribute("title") || el.name || el.id || "";
    return t.replace(/\s+/g, " ").trim().slice(0, 240);
  }
  function kind(el) {
    if (el.tagName === "TEXTAREA") return "textarea";
    if (el.tagName === "SELECT") return "select";
    if (el.tagName === "INPUT") { var t = (el.getAttribute("type") || "text").toLowerCase(); return TYPES[t] ? t : null; }
    return null;
  }
  function sensitive(el) {
    var t = (el.getAttribute("type") || "").toLowerCase();
    if (/^(password|email|tel|file|search|hidden)$/.test(t)) return true;
    var ac = (el.getAttribute("autocomplete") || "").toLowerCase();
    if (/name|email|tel|street|address|postal|cc-|bday|sex|username|password|one-time/.test(ac)) return true;
    return [labelOf(el), el.name || "", el.id || "", el.getAttribute("placeholder") || ""].some(function (s) { return SENSITIVE.test(String(s).replace(/([a-z])([A-Z])/g, "$1 $2")); });
  }
  function eligible(el) {
    if (!el || !kind(el) || el.disabled || el.readOnly || el.closest(BLOCKED)) return false;
    if (el.tagName === "SELECT" && (el.multiple ? el.options.length < 2 : [].filter.call(el.options, function (o) { return o.value !== "" && !o.disabled; }).length < 2)) return false;
    if (el.tagName === "INPUT" && el.type === "number" && el.closest("table")) return false;
    return !sensitive(el);
  }
  function key(el) { if (!el.dataset.ahSk) el.dataset.ahSk = "f" + (++uid); return el.dataset.ahSk; }
  function scope(el) { return el.closest("form,.mbox,[role=dialog],.qrow,.panel,.stage-card,.card,section,main") || document.body; }
  function fieldsIn(container) {
    return [].slice.call(container.querySelectorAll("input,textarea,select")).filter(function (el) {
      return kind(el) || (el.tagName === "INPUT" && /^(checkbox|radio)$/.test(el.type));
    }).slice(0, 60);
  }
  function describe(el) {
    var k = kind(el) || el.type, f = { key: key(el), label: labelOf(el), type: k === "radio" ? "radio" : k, placeholder: el.getAttribute("placeholder") || "", required: !!el.required };
    var secret = sensitive(el) || el.closest(BLOCKED);
    if (el.tagName === "SELECT") {
      f.options = [].filter.call(el.options, function (o) { return o.value !== "" && !o.disabled; }).slice(0, 120).map(function (o) { return { value: o.value, label: o.textContent.trim() }; });
      f.multiple = el.multiple; f.value = secret ? "" : el.multiple ? [].filter.call(el.options, function (o) { return o.selected; }).map(function (o) { return o.value; }).join(", ") : el.value;
    } else if (el.type === "checkbox" || el.type === "radio") {
      f.type = "checkbox"; f.value = el.checked ? "true" : "false";
    } else {
      f.value = secret ? "" : String(el.value || "").slice(0, 1500);
      if (el.min) f.min = el.min; if (el.max) f.max = el.max;
      if (el.maxLength > 0) f.maxlength = el.maxLength;
    }
    return f;
  }
  function heading(container) {
    var h = container.querySelector("h1,h2,h3,legend") || (container.closest("main") || document).querySelector("h1,h2,h3");
    return h ? h.textContent.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  }

  // ---- filling -------------------------------------------------------------
  function fill(el, value) {
    var before = el.tagName === "SELECT" && el.multiple ? [].map.call(el.options, function (o) { return o.selected; }) : el.value;
    if (el.tagName === "SELECT" && el.multiple) {
      var list = Array.isArray(value) ? value : [value];
      [].forEach.call(el.options, function (o) { o.selected = list.indexOf(o.value) >= 0; });
    } else {
      var setter = Object.getOwnPropertyDescriptor(el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value").set;
      setter.call(el, Array.isArray(value) ? value[0] : value);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.classList.add("ah-sg-filled"); setTimeout(function () { el.classList.remove("ah-sg-filled"); }, 1600);
    return function undo() {
      if (Array.isArray(before)) [].forEach.call(el.options, function (o, i) { o.selected = before[i]; }); else el.value = before;
      el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
    };
  }
  function note(message, error, undo) {
    var old = document.querySelector(".ah-sg-toast"); if (old) old.remove();
    var t = document.createElement("div"); t.className = "ah-sg-toast" + (error ? " is-error" : ""); t.setAttribute("role", error ? "alert" : "status");
    var span = document.createElement("span"); span.textContent = message; t.appendChild(span);
    if (undo) { var b = document.createElement("button"); b.type = "button"; b.textContent = "Undo"; b.onclick = function () { undo(); t.remove(); }; t.appendChild(b); }
    document.body.appendChild(t); setTimeout(function () { if (t.parentNode) t.remove(); }, error ? 7000 : 6000);
  }
  function suggest(targets, anchor) {
    if (busy || !targets.length) return;
    var container = scope(anchor), all = fieldsIn(container);
    targets.forEach(function (t) { if (all.indexOf(t) < 0) all.unshift(t); });
    all = all.slice(0, 60);
    var body = {
      page: { title: document.title.slice(0, 200), heading: heading(container), section: (container.querySelector("h3,h2,legend") || {}).textContent || "", path: location.pathname.slice(0, 200) },
      fields: all.map(describe), targets: targets.map(key)
    };
    var headers = { apikey: C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, token = session();
    if (token) headers.Authorization = "Bearer " + token;
    busy = true; setBusy(true);
    fetch(C.SUPABASE_URL + "/functions/v1/ai-suggest", { method: "POST", headers: headers, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.values) { note(res.j.error || "No suggestion is available right now.", true); return; }
        var undos = [];
        targets.forEach(function (el) { var v = res.j.values[key(el)]; if (v !== undefined && el.isConnected) undos.push(fill(el, v)); });
        if (!undos.length) { note("No suitable suggestion was found. Add more detail and try again.", true); return; }
        note((undos.length > 1 ? undos.length + " fields filled" : "Suggestion filled in") + ". Check it before you save.", false, function () { undos.forEach(function (u) { u(); }); });
        if (targets.length === 1 && targets[0].isConnected) targets[0].focus();
      })
      .catch(function () { note("Could not reach the suggestion service. Check your connection and try again.", true); })
      .then(function () { busy = false; setBusy(false); });
  }

  // ---- the chip ------------------------------------------------------------
  function buildChip() {
    chip = document.createElement("div"); chip.className = "ah-sg-chip"; chip.hidden = true;
    chip.innerHTML = '<button type="button" class="ah-sg-one" title="AI suggestion for this field (Alt+Shift+S)"><span aria-hidden="true">✦</span> <span class="ah-sg-label">Suggest</span></button><button type="button" class="ah-sg-all" title="Fill every empty field in this form with AI suggestions">Fill empty</button>';
    chip.addEventListener("mousedown", function (e) { e.preventDefault(); });
    chip.addEventListener("mouseenter", function () { clearTimeout(hideTimer); });
    chip.addEventListener("mouseleave", scheduleHide);
    chip.querySelector(".ah-sg-one").onclick = function () { if (current) suggest([current], current); };
    chip.querySelector(".ah-sg-all").onclick = function () { if (current) suggest(emptySiblings(current), current); };
    document.body.appendChild(chip);
  }
  function emptySiblings(el) {
    return fieldsIn(scope(el)).filter(function (x) { return x === el || (eligible(x) && visible(x) && (x.tagName === "SELECT" ? !x.value : !String(x.value || "").trim())); }).slice(0, 25);
  }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function setBusy(on) {
    if (!chip) return; chip.classList.toggle("is-busy", on);
    chip.querySelector(".ah-sg-label").textContent = on ? "Suggesting…" : "Suggest";
    chip.querySelectorAll("button").forEach(function (b) { b.disabled = on; });
  }
  function place(el) {
    if (!chip) buildChip();
    var r = el.getBoundingClientRect(); if (!r.width || !r.height) return hide();
    current = el; clearTimeout(hideTimer);
    chip.querySelector(".ah-sg-all").hidden = emptySiblings(el).length < 3;
    chip.hidden = false;
    var w = chip.offsetWidth || 90, h = chip.offsetHeight || 26, tall = el.tagName === "TEXTAREA" && r.height > 60;
    var top = tall ? r.bottom - h - 6 : r.top - h + 4, left = Math.max(4, Math.min(r.right - w - (tall ? 6 : 0), window.innerWidth - w - 4));
    if (!tall && top < 4) top = r.bottom - 4;
    chip.style.top = (top + window.scrollY) + "px"; chip.style.left = (left + window.scrollX) + "px";
  }
  function hide() { if (chip && !busy) { chip.hidden = true; current = null; } }
  function scheduleHide() { clearTimeout(hideTimer); hideTimer = setTimeout(function () { if (!current || document.activeElement !== current) hide(); }, 350); }

  function start() {
    document.addEventListener("focusin", function (e) { if (available() && eligible(e.target)) place(e.target); else if (!chip || !chip.contains(e.target)) scheduleHide(); });
    document.addEventListener("focusout", function () { scheduleHide(); });
    document.addEventListener("mouseover", function (e) { var t = e.target; if (available() && t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") && eligible(t) && document.activeElement !== current) place(t); });
    document.addEventListener("mouseout", function (e) { if (current && e.target === current && document.activeElement !== current) scheduleHide(); });
    window.addEventListener("scroll", function () { if (current && chip && !chip.hidden) place(current); }, { passive: true, capture: true });
    window.addEventListener("resize", function () { if (current && chip && !chip.hidden) place(current); });
    document.addEventListener("keydown", function (e) {
      if (e.altKey && e.shiftKey && (e.key === "S" || e.key === "s") && available() && eligible(document.activeElement)) { e.preventDefault(); suggest([document.activeElement], document.activeElement); }
    });
  }
  // The status is fetched only once someone first interacts with a form field,
  // so pages without forms (and visitors who never type) make no extra request.
  var pending = null;
  function ensureStatus(el) {
    if (status || !el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !eligible(el)) return;
    if (!pending) pending = loadStatus().then(function (v) { status = v; return v; });
    pending.then(function () { if (available() && document.activeElement === el) place(el); });
  }
  function warm(e) { ensureStatus(e.target); }
  document.addEventListener("focusin", warm, true);
  document.addEventListener("mouseover", warm, true);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.AHSuggest = { eligible: function (el) { return available() && eligible(el); }, suggest: function (el) { if (eligible(el)) suggest([el], el); }, refresh: function () { try { sessionStorage.removeItem(STATUS_KEY); } catch (e) { /* ignore */ } return loadStatus().then(function (v) { status = v; return v; }); } };
})();
