/* js/offline-cache.js - fast, offline-safe dashboard reads.
   Loaded before the Supabase client is created. It wraps window.fetch for READS only:
     - database table reads (GET /rest/v1/...) and a fixed list of read-only functions
       (POST /rest/v1/rpc/<name> where the name is in READS below).
   Online: the request goes to the server as normal, and a copy of a successful answer is kept
   for this browser tab (memory + sessionStorage), per signed-in user.
   Offline, a failed connection or a stalled one (no answer in 10 seconds): the saved copy is
   returned at once, so dashboard tabs still open, and a quiet notice says the information was
   saved earlier. When the connection returns, open screens refresh themselves (AHRefresh).
   Changes (insert, update, delete, other functions, sign-in, storage, edge functions) are never
   answered from the copy: they go to the server and fail normally if there is no connection.
   The copy is cleared on sign-out, never shared between users, and disappears when the tab is
   closed. */
(function () {
  "use strict";
  if (!window.fetch || window.AHOfflineCache) return;
  var READS = ("can_read can_write portal_data portal_phase5_data portal_exam_analytics portal_current_intake portal_exam_course_roster " +
    "student_portal_access student_portal_exams student_academic_record student_deferment_options student_next_intake_eligibility " +
    "student_course_addition_options student_course_addition_eligibility tutor_roster tutor_submissions admin_tutor_accounts " +
    "admin_lecturer_stats admin_action_center admin_student_360 admin_student_360_detail admin_legacy_result_archive " +
    "admin_verified_receipt_register admin_list_document_template_versions admin_read_document_draft admin_get_ai_assist_settings " +
    "admin_get_recruitment_ai_settings admin_staff_identity_ids audit_center system_health_snapshot system_audit_snapshot " +
    "release_readiness_snapshot management_analytics management_analytics_breakdown recruitment_review_applications " +
    "recruitment_feedback_history recruitment_feedback_tracking recruitment_public_vacancies recruitment_public_vacancy " +
    "grading_rules my_full_result payment_totals system_alerts_list profile_changes_waiting results_waiting tutor_feedback " +
    "academic_calendar_published communication_channel_settings governance_can_assign_role ahct_academic_document_eligibility").split(" ");
  var PREFIX = "ahc1:", MAX_ENTRIES = 160, MAX_BODY = 400000, STALL_MS = 10000;
  var realFetch = window.fetch.bind(window), mem = new Map(), notice = null;

  function userOf(headers) {
    try {
      var h = headers && (typeof headers.get === "function" ? headers.get("Authorization") : headers.Authorization || headers.authorization);
      var tok = String(h || "").replace(/^Bearer\s+/i, "").split(".")[1];
      if (!tok) return "anon";
      var p = JSON.parse(atob(tok.replace(/-/g, "+").replace(/_/g, "/")));
      return p.sub || p.role || "anon";
    } catch (e) { return "anon"; }
  }
  function describe(input, init) {
    var url = typeof input === "string" ? input : input && input.url, method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    if (!url || url.indexOf("/rest/v1/") < 0) return null;
    var path = url.split("/rest/v1/")[1] || "", headers = (init && init.headers) || (input && input.headers);
    if (method === "GET") return { key: userOf(headers) + " GET " + path };
    var m = /^rpc\/([a-z0-9_]+)/.exec(path);
    if (method === "POST" && m && READS.indexOf(m[1]) >= 0 && (!init || typeof init.body === "string" || init.body == null)) return { key: userOf(headers) + " RPC " + path + " " + (init && init.body || "") };
    return null;
  }
  function load(key) {
    if (mem.has(key)) return mem.get(key);
    try { var raw = sessionStorage.getItem(PREFIX + key); if (raw) { var v = JSON.parse(raw); mem.set(key, v); return v; } } catch (e) {}
    return null;
  }
  function save(key, v) {
    mem.delete(key); mem.set(key, v);
    if (mem.size > MAX_ENTRIES) mem.delete(mem.keys().next().value);
    try { sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); }
    catch (e) { clearStored(); try { sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); } catch (e2) {} }
  }
  function clearStored() { try { Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf(PREFIX) === 0) sessionStorage.removeItem(k); }); } catch (e) {} }
  function clear() { mem.clear(); clearStored(); }
  // First paint: while a dashboard starts, a copy saved in this tab in the last 10 minutes is shown at once and the
  // real answer updates the copy. The dashboard then refreshes itself, so nothing old stays on screen.
  // A copy taken before this person's last change is never used for this: it would show the old value.
  var preferring = false, usedSaved = false, FRESH_MS = 600000, startedAt = 0, since = 0, waiting = [], renewing = false, WROTE = "ahc-wrote";
  function lastChange() { try { return Number(sessionStorage.getItem(WROTE)) || 0; } catch (e) { return 0; } }
  function prefer(on) { preferring = !!on; if (on) { usedSaved = false; startedAt = Date.now(); since = startedAt - FRESH_MS; waiting = []; } return usedSaved; }
  // After a start from saved copies: waits for the real answers already on their way, then runs the dashboard's own load
  // once more with exactly those answers, so nothing is asked twice. A change made meanwhile ends this at once.
  function renew(run) {
    var from = startedAt, mine = waiting; waiting = [];
    return Promise.all(mine).then(function () {
      if (lastChange() < from) { since = from; renewing = preferring = true; }
      var end = function () { if (renewing) { renewing = preferring = false; } };
      return Promise.resolve().then(run).then(end, function (e) { end(); throw e; });
    });
  }
  // Functions and services that change nothing, besides READS.
  var HARMLESS = /\/rest\/v1\/rpc\/(my_appearance|my_signature|student_password_is_id)\b|\/functions\/v1\/(student-document|document-branding\?logo)|\/auth\/v1\//;
  function noteChange(url, method) {
    if (!/\/(rest|functions|storage)\/v1\//.test(url) || method === "GET" || method === "HEAD" || method === "OPTIONS" || HARMLESS.test(url)) return;
    try { sessionStorage.setItem(WROTE, String(Date.now())); } catch (e) {}
    if (renewing) { renewing = preferring = false; }
  }
  function answer(v, why) {
    var h = new Headers(v.h || {}); h.set("x-ah-saved-copy", "1");
    if (why !== "first") showNotice(why);
    return new Response(v.b, { status: v.s, statusText: "OK", headers: h });
  }
  // The notice appears once per connection problem (not on every tab switch), bottom right,
  // closes itself after 5 seconds and has a close button. It can appear again only after the
  // connection has worked again and at least a minute has passed.
  var NOTICE_MS = 5000, QUIET_MS = 60000, episode = false, lastShown = 0, noticeTimer = 0;
  function showNotice(why) {
    if (episode || notice || !document.body || Date.now() - lastShown < QUIET_MS) return;
    episode = true; lastShown = Date.now();
    notice = document.createElement("div"); notice.className = "ah-offline-note"; notice.setAttribute("role", "status"); notice.setAttribute("aria-live", "polite");
    var msg = navigator.onLine === false ? "You are offline." : why === "slow" ? "The connection is slow." : "The connection was lost.";
    notice.innerHTML = '<span class="ah-offline-dot" aria-hidden="true"></span><span class="ah-offline-text">' + msg + ' Showing information saved earlier. Changes need a connection.</span><button type="button" class="ah-offline-close" aria-label="Close this message">&times;</button>';
    notice.querySelector("button").addEventListener("click", hideNotice);
    document.body.appendChild(notice);
    requestAnimationFrame(function () { if (notice) notice.classList.add("is-shown"); });
    noticeTimer = setTimeout(hideNotice, NOTICE_MS);
  }
  function hideNotice() {
    clearTimeout(noticeTimer); if (!notice) return;
    var n = notice; notice = null; n.classList.remove("is-shown"); n.classList.add("is-leaving");
    setTimeout(function () { n.remove(); }, 220);
  }
  // The connection works again: close the notice and allow it for the next problem.
  function recovered() { episode = false; hideNotice(); }
  window.addEventListener("online", recovered);

  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input && input.url;
    if (url && /\/auth\/v1\/logout/.test(url)) clear();
    var d = null; try { d = describe(input, init); } catch (e) { d = null; }
    if (!d) { if (url) noteChange(url, String((init && init.method) || (input && input.method) || "GET").toUpperCase()); return realFetch(input, init); }
    var saved = load(d.key);
    if (saved && navigator.onLine === false) return Promise.resolve(answer(saved));
    if (renewing && saved && saved.t && saved.t >= since && saved.t > lastChange()) return Promise.resolve(answer(saved, "first")); // this answer arrived a moment ago
    var stored = null, net = realFetch(input, init).then(function (res) {
      if (res.ok) {
        stored = res.clone().text().then(function (b) {
          if (b.length > MAX_BODY) return;
          var h = {}; ["content-type", "content-range", "preference-applied"].forEach(function (n) { var x = res.headers.get(n); if (x) h[n] = x; });
          save(d.key, { s: res.status, h: h, b: b, t: Date.now() });
        }).catch(function () {});
        if (navigator.onLine !== false) recovered();
      }
      return res;
    });
    if (preferring && !renewing) waiting.push(net.then(function () { return stored; }).catch(function () {}));
    if (!saved) return net;
    if (preferring && saved.t && saved.t >= since && saved.t > lastChange()) { usedSaved = true; net.catch(function () {}); return Promise.resolve(answer(saved, "first")); }
    // A stalled connection: answer from the saved copy; the real answer still updates the copy.
    // The timer is cancelled as soon as the real answer (or error) arrives, so the notice only
    // appears when the saved copy is really shown to the person.
    return new Promise(function (ok, fail) {
      var done = false;
      var timer = setTimeout(function () { if (done) return; var v = load(d.key); if (v) { done = true; ok(answer(v, "slow")); } }, STALL_MS);
      net.then(function (res) { clearTimeout(timer); if (!done) { done = true; ok(res); } },
        function (err) { clearTimeout(timer); if (done) return; done = true; var v = load(d.key); if (v) ok(answer(v)); else fail(err); });
    });
  };
  window.AHOfflineCache = { clear: clear, prefer: prefer, renew: renew, isRead: function (input, init) { return !!describe(input, init); } };
})();
