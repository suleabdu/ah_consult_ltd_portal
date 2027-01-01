/* =============================================================================
   js/apply-window.js  -  the Student Hub "Apply now" window (V19.3, redesigned in V20.4.6).
   One window, no separate sign-up page:
     1. Course          - prefilled from the course card that was selected, or, when opened from an
                          "Apply now" button (#apply), chosen here: category first, then the course.
     2. About you       - names, date of birth and gender.
     3. Contact         - WhatsApp number and consent, state and address.
     4. Photo, account  - passport (shrunk to 10 KB by js/passport-photo.js), email and one password.
     5. Check and pay   - everything checked once with Edit links, then the payment gateway or a bank transfer.
   Once the payment is verified the applicant is taken, signed in, to their application profile (apply.html).
   It uses the same database calls as apply.html (start_application, save_application_form,
   create-application, verify-payment, claim_payment, submit_application), so both routes
   produce the same application.
   AHApplyWindow.open({ code, mode })  mode: 'course' (default) | 'package' | 'status' | 'choose'
   ============================================================================= */
(function () {
  "use strict";
  var C = window.APPLY_CONFIG || {}, sb = null;
  var STATES = ["Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River","Delta","Ebonyi","Edo","Ekiti","Enugu","FCT","Gombe","Imo","Jigawa","Kaduna","Kano","Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo","Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara"];
  var RANK = ["beginner", "intermediate", "advanced", "professional"];
  var FORM_KEY = "ahct_aw_form";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var naira = function (n) { return "₦" + Number(n || 0).toLocaleString("en-NG"); };
  var rk = function (c) { var i = RANK.indexOf(String(c).toLowerCase()); return i < 0 ? 99 : i; };
  var ngPhone = function (s) { var d = String(s || "").trim().replace(/[\s().-]/g, ""); if (/^234[789][01]\d{8}$/.test(d)) d = "+" + d; return d; };
  var maxDob = function () { var d = new Date(); return new Date(Date.UTC(d.getUTCFullYear() - 16, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10); };
  var validDob = function (v) { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || "")) return false; var d = new Date(v + "T00:00:00Z"); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v && v <= maxDob(); };
  var uid = function () { return window.crypto && crypto.randomUUID ? crypto.randomUUID() : "aw-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12); };

  var MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var longDate = function (v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return m ? Number(m[3]) + " " + MONTHS[m[2] - 1] + " " + m[1] : v || ""; };
  // One small drawing per kind of course, matched on its name; any other course gets the book.
  var ICONS = [[/autocad|draft/i, "M12 3v4M10 7h4M11 7L6 21M13 7l5 14M8 15c2.6 1.6 5.4 1.6 8 0"], [/archicad|interior|design studio/i, "M3 11l9-7 9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6"], [/revit|bim|struct|civil/i, "M6 21V4h12v17M4 21h16M10 8h0M14 8h0M10 12h0M14 12h0M10.500 21v-4h3v4"],
    [/sketchup|3d|model/i, "M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500"], [/lumion|anim|render|video/i, "M3 5h18v14H3zM10 9l5 3-5 3z"], [/graphic|photo|illustrat|corel/i, "M4 20l1-4L16 5l3 3L8 19zM13.500 7.500l3 3"], [/./, "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"]];
  var svg = function (d, cls) { return '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>'; };
  // Wording and added questions published by staff: js/application-questions.js. Added answers are kept in S.form.extra.
  var Q = window.AHQuestions, STEP = { 2: "about", 3: "contact", 4: "photo" }, XO = { prefix: "aw_", err: "awe_", field: "aw-field", wide: "wide", errClass: "aw-err" }, CORE = ["surname", "firstName", "otherNames", "phone", "state", "address", "email"];
  var courseIcon = function (name) { return svg(ICONS.filter(function (x) { return x[0].test(name || "course"); })[0][1], "aw-ico"); };

  // ---------- state ----------
  var S = { dlg: null, body: null, foot: null, step: 1, mode: "course", courses: [], pkgs: [], intakes: [], intake: "", cat: "", picked: [], extra: [], extraOpen: false, part: 1, choose: false, editing: false, user: null, app: null, photo: null, photoUrl: null, form: {} };

  // The database library arrives with the first application somebody opens, not with the page.
  var library = null;
  function needLibrary() {
    if (window.supabase) return Promise.resolve();
    return library = library || new Promise(function (ok) {
      var s = document.createElement("script"); s.src = "/vendor/supabase.min.js"; s.onload = ok;
      s.onerror = function () { library = null; s.remove(); ok(); }; document.head.appendChild(s);
    });
  }
  function client() {
    if (sb) return sb;
    if (!window.supabase || !/^https:\/\//.test(C.SUPABASE_URL || "") || !C.SUPABASE_ANON_KEY) return null;
    sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
    return sb;
  }
  async function call(fn, body) {
    var s = await sb.auth.getSession(), session = s.data && s.data.session;
    if (!session) return { ok: false, error: "Please sign in again to continue." };
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 45000);
    try {
      var r = await fetch(C.SUPABASE_URL + "/functions/v1/" + fn, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + session.access_token }, body: JSON.stringify(body) });
      var j = await r.json().catch(function () { return {}; }); j.ok = r.ok && !j.error; return j;
    } catch (e) { return { ok: false, error: e && e.name === "AbortError" ? "This is taking too long. Check your connection and try again." : "We could not reach the server. Check your internet connection and try again." }; }
    finally { clearTimeout(t); }
  }
  function friendly(m) {
    m = String(m || "");
    if (/duplicate key|unique constraint|already exists/i.test(m)) return "You already have an application. Open your application profile to continue it.";
    if (/jwt|session|not signed in/i.test(m)) return "Your session has expired. Please sign in again.";
    if (/network|fetch|timeout/i.test(m)) return "We could not reach the server. Your details are kept on this device; check your connection and try again.";
    if (/not open|intake/i.test(m)) return "This intake is no longer open. Choose an available intake.";
    return m || "Something went wrong. Please try again.";
  }

  // ---------- catalogue ----------
  async function loadCatalogue() {
    var r = await Promise.all([
      sb.from("courses").select("code,name,category,fee_ngn,in_full_package").eq("is_active", true).eq("workflow_status", "published"),
      sb.from("packages").select("code,name,fee_ngn,max_courses").eq("is_active", true),
      sb.from("intakes").select("id,label,opens_at,closes_at,is_active").eq("is_active", true), Q.load(sb)
    ]);
    if (r[0].error) throw new Error("The course list could not be loaded. Please try again.");
    S.courses = (r[0].data || []).sort(function (a, b) { return rk(a.category) - rk(b.category) || a.name.localeCompare(b.name); });
    S.pkgs = r[1].data || [];
    var now = Date.now();
    S.intakes = (r[2].data || []).filter(function (x) { return (!x.opens_at || now >= +new Date(x.opens_at)) && (!x.closes_at || now <= +new Date(x.closes_at)); });
    if (!S.intake || !S.intakes.some(function (x) { return x.id === S.intake; })) S.intake = S.intakes[0] ? S.intakes[0].id : "";
  }
  var cats = function () { var seen = []; S.courses.forEach(function (c) { if (seen.indexOf(c.category) < 0) seen.push(c.category); }); return seen.sort(function (a, b) { return rk(a) - rk(b); }); };
  var pkgCats = function () { var seen = []; S.courses.filter(function (c) { return c.in_full_package; }).forEach(function (c) { if (seen.indexOf(c.category) < 0) seen.push(c.category); }); return seen.sort(function (a, b) { return rk(a) - rk(b); }); };
  var course = function (code) { return S.courses.filter(function (c) { return c.code === code; })[0] || null; };
  // A link may name the course instead of giving its code: AutoCAD, or AutoCAD and Beginner. S.courses is sorted by level.
  var byName = function (name, cat) { var n = String(name || "").trim().toLowerCase(); return n ? S.courses.filter(function (c) { return c.name.toLowerCase().indexOf(n) === 0 && (!cat || c.category.toLowerCase() === String(cat).toLowerCase()); })[0] || null : null; };
  var pkg = function () { return S.mode === "package" ? S.pkgs[0] || null : null; };
  var picked = function () { return S.picked.map(course).filter(Boolean); };
  // Courses taken on top of the package, each at its own fee.
  var extras = function () { return S.mode === "package" ? (S.extra || []).map(course).filter(Boolean) : []; };
  var chosen = function () { return picked().concat(extras()); };
  // The package covers one course from every category, or as many as its limit allows.
  var pkgNeed = function () { var p = S.pkgs[0], n = pkgCats().length; return p && Number(p.max_courses) ? Math.min(Number(p.max_courses), n) : n; };
  var total = function () { var p = pkg(); return p ? extras().reduce(function (s, c) { return s + Number(c.fee_ngn || 0); }, Number(p.fee_ngn || 0)) : picked().reduce(function (s, c) { return s + Number(c.fee_ngn || 0); }, 0); };
  function selectionValid() {
    if (S.mode === "package") { var got = picked().map(function (c) { return c.category; }); return pkgNeed() > 0 && S.picked.length === pkgNeed() && picked().every(function (c, i) { return c.in_full_package && got.indexOf(c.category) === i; }); }
    return S.picked.length > 0 && picked().length === S.picked.length && picked().every(function (c) { return c.category === S.cat; });
  }

  // ---------- window frame ----------
  var STEPS = ["Course", "About you", "Contact", "Photo and account", "Check and pay"];
  // The chosen course and the total, in view at every step while the form is filled in.
  function showSum(on) {
    var list = picked(), p = pkg(), name = p ? p.name : list[0] ? list[0].name : "", sub = p ? list.length + " of " + pkgNeed() + " courses chosen" + (extras().length ? ", " + extras().length + " extra" : "") : list[0] ? list[0].category : "";
    var fee = naira(S.app && S.app.status === "pending_payment" && S.app.total_ngn || total()), side = S.dlg.querySelector("#awSideSum"), mini = S.dlg.querySelector("#awMini");
    side.innerHTML = name ? "<span>" + esc(name) + "<small>" + esc(sub) + "</small></span><b>" + fee + "</b>" : "<span>No course chosen yet</span>";
    mini.innerHTML = name ? "<span>" + esc(name) + " <small>" + esc(sub) + "</small></span><b>" + fee + "</b>" : "";
    side.hidden = !on; mini.hidden = !on || !name || S.step === 5;   // step 5 shows the total on the page itself
  }
  function frame() {
    if (S.dlg) return;
    var d = document.createElement("dialog"); d.className = "aw"; d.setAttribute("aria-labelledby", "awTitle");
    d.innerHTML = '<div class="aw-shell"><aside class="aw-side" aria-label="Your application"><p class="aw-brand"><img src="/assets/brand/mark-light.svg?v=2" alt="" width="52" height="52"><span>AH Student Hub</span></p><div class="aw-art" aria-hidden="true"></div>' +
      '<ol class="aw-steps" id="awSteps" aria-label="Application steps">' + STEPS.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ol><div class="aw-side-sum" id="awSideSum" hidden></div></aside>' +
      '<div class="aw-main"><header class="aw-head"><div class="aw-head-t"><p class="aw-eyebrow" id="awEyebrow">AH STUDENT HUB · APPLICATION</p><h2 id="awTitle" tabindex="-1" aria-describedby="awProgressText">Apply for training</h2></div>' +
      '<button type="button" class="aw-x" data-aw-close aria-label="Close the application window">✕</button>' +
      '<div class="aw-progress" id="awProgress" hidden><p id="awProgressText"></p><div aria-hidden="true"><i id="awProgressBar"></i></div></div></header>' +
      '<div class="aw-body" id="awBody" tabindex="-1"></div><div class="aw-mini" id="awMini" hidden></div><footer class="aw-foot" id="awFoot"></footer></div></div>';
    document.body.appendChild(d);
    S.dlg = d; S.body = d.querySelector("#awBody"); S.foot = d.querySelector("#awFoot");
    d.querySelector("[data-aw-close]").onclick = close;
    d.addEventListener("cancel", function (e) { e.preventDefault(); close(); });
    // Messages next to the fields (js/form-errors.js); only the details step has a form to check.
    S.errs = window.AHFormErrors.bind({ root: S.body, errors: function () { return S.body.querySelector("#aw_surname") ? detailErrors(readForm()) : {}; },
      input: function (k) { return S.body.querySelector("#aw_" + k); }, message: function (k) { return S.body.querySelector("#awe_" + k); } });
  }
  function close() { keepForm(); if (S.dlg && S.dlg.open) S.dlg.close(); document.documentElement.classList.remove("aw-lock"); }
  function steps(n, title, plain) {   // plain: a page outside the five steps
    S.step = n; S.dlg.querySelector("#awTitle").textContent = title; S.dlg.querySelector("#awSteps").hidden = !!plain; S.dlg.querySelector("#awProgress").hidden = !!plain || n > 5;
    S.dlg.querySelectorAll("#awSteps li").forEach(function (li, i) { li.className = i + 1 < n ? "done" : i + 1 === n ? "on" : ""; if (i + 1 === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    S.dlg.querySelector("#awProgressText").innerHTML = plain || n > 5 ? "" : "<b>Step " + n + " of 5</b>" + (STEPS[n] ? " · Next: " + esc(STEPS[n]) : " · Last step"); S.dlg.querySelector("#awProgressBar").style.width = n * 20 + "%";
    showSum(!plain && n <= 5 && picked().length + (S.choose ? 1 : 0) > 0);
    S.body.scrollTop = 0;
  }
  function say(msg, kind) { var n = S.body.querySelector(".aw-note"); if (!n) { n = document.createElement("div"); S.body.prepend(n); } n.className = "aw-note " + (kind || "e"); n.setAttribute("role", kind === "e" || !kind ? "alert" : "status"); n.innerHTML = msg; n.scrollIntoView({ block: "nearest" }); }
  function busy(b, t) { if (!b) return; b.dataset.label = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="aw-spin" aria-hidden="true"></span>' + esc(t); }
  function idle(b) { if (!b) return; b.disabled = false; if (b.dataset.label) b.innerHTML = b.dataset.label; }
  function loading(t) { S.body.innerHTML = '<div class="aw-loading"><span class="aw-spin" aria-hidden="true"></span>' + esc(t) + "</div>"; S.foot.innerHTML = ""; }

  // ---------- open ----------
  async function open(opts) {
    opts = opts || {};
    frame(); document.documentElement.classList.add("aw-lock");
    if (!S.dlg.open) S.dlg.showModal();
    loading("Opening the application…");
    if (!window.supabase) await needLibrary();
    if (!client()) { location.href = "/apply?mode=up"; return; }
    try {
      var s = await sb.auth.getSession(); S.user = s.data && s.data.session ? s.data.session.user : null;
      await loadCatalogue();
    } catch (e) { S.body.innerHTML = '<div class="aw-note e" role="alert">' + esc(e.message) + "</div>"; footer([["Close", close, "g"]]); return; }
    if (opts.mode === "status") return statusStep();
    if (!S.intakes.length) { S.body.innerHTML = '<div class="aw-empty"><h3>Applications are closed right now</h3><p>There is no open intake at the moment. Please check the academic calendar or contact the admissions office for the next intake date.</p>' + (S.user ? "" : '<p>Already applied? <a href="/apply#signin">Sign in to your application</a></p>') + '</div>'; footer([["Close", close, "g"]]); return; }
    // From a course card the course is already chosen; from Apply now, or for the Full Package, it is chosen here.
    var c = opts.mode === "course" || !opts.mode ? course(opts.code) || byName(opts.code, opts.category) : null;
    if (opts.intake && S.intakes.some(function (x) { return x.id === opts.intake; })) S.intake = opts.intake;
    S.mode = opts.mode === "package" ? "package" : "course"; S.choose = !c; S.cat = c ? c.category : ""; S.picked = c ? [c.code] : []; S.extra = [];
    try { S.form = JSON.parse(sessionStorage.getItem(FORM_KEY) || "{}") || {}; } catch (_) { S.form = {}; }
    if (S.user) await loadMine();
    if (S.choose && S.app && S.app.status === "draft") await officeChoice();
    if (S.app && S.app.status && S.app.status !== "draft") return existingStep();
    detailsStep();
  }
  // A student registered by the office finds the courses the office already chose.
  async function officeChoice() {
    var r = await sb.from("application_courses").select("course_code,fee_ngn").eq("application_id", S.app.id), rows = (r.data || []).filter(function (x) { return course(x.course_code); });
    if (!rows.length) return;
    var pack = S.app.package_code && S.pkgs[0] && S.pkgs[0].code === S.app.package_code, codes = function (list) { return list.map(function (x) { return x.course_code; }); };
    if (pack) { S.mode = "package"; S.cat = ""; S.picked = codes(rows.filter(function (x) { return !Number(x.fee_ngn); })); S.extra = codes(rows.filter(function (x) { return Number(x.fee_ngn); })); }
    else if (S.mode !== "package" && rows.every(function (x) { return course(x.course_code).category === course(rows[0].course_code).category; })) { S.cat = course(rows[0].course_code).category; S.picked = codes(rows); }
    if (S.app.intake_id && S.intakes.some(function (x) { return x.id === S.app.intake_id; })) S.intake = S.app.intake_id;
  }
  async function loadMine() {
    var r = await Promise.all([
      sb.from("profiles").select("full_name,phone,email").eq("id", S.user.id).maybeSingle(),
      sb.from("applications").select("*").eq("user_id", S.user.id).not("status", "in", "(expired,rejected)").order("created_at", { ascending: false }).limit(1)
    ]);
    var p = r[0].data || {}, a = (r[1].data || [])[0] || null; S.app = a;
    var fd = (a && a.form_data) || {}, parts = String(p.full_name || "").trim().split(/\s+/).filter(Boolean);
    var base = { firstName: parts[0] || "", surname: parts.length > 1 ? parts[parts.length - 1] : "", otherNames: parts.length > 2 ? parts.slice(1, -1).join(" ") : "", phone: p.phone || "", email: S.user.email };
    S.form = Object.assign({}, base, fd, { extra: Q.values(a && a.extra_answers) }, S.form, { email: S.user.email });
  }

  // ---------- steps 1 to 4: details ----------
  function field(id, label, control, req, wide) { return '<div class="aw-field' + (wide ? " wide" : "") + '"><label for="aw_' + id + '">' + (CORE.indexOf(id) >= 0 ? Q.word(id, label) : label) + (req === false ? ' <small>(optional)</small>' : ' <span class="req">*</span>') + "</label>" + (CORE.indexOf(id) >= 0 ? Q.help(id) : "") + control + '<p class="aw-err" id="awe_' + id + '"></p></div>'; }
  function inp(id, type, ac, extra) { var v = S.form[id]; return '<input id="aw_' + id + '" type="' + type + '" autocomplete="' + ac + '" value="' + esc(v == null ? "" : v) + '"' + (extra || "") + ">"; }
  function radio(group, id, value, on, title, sub, fee, icon) {
    return '<label class="aw-opt' + (on ? " on" : "") + '"><input type="radio" name="' + group + '" id="' + id + '" value="' + esc(value) + '"' + (on ? " checked" : "") + '>' + (icon || "") + '<span><b>' + esc(title).replace(/\//g, "/<wbr>") + "</b>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span>" + (fee ? "<em>" + fee + "</em>" : "") + "</label>";
  }
  // Opened from an "Apply now" button: category first, then the courses in it.
  function chooserHtml() {
    var p = S.pkgs[0], opts = cats().map(function (cat, i) {
      var list = S.courses.filter(function (c) { return c.category === cat; }), fees = list.map(function (c) { return Number(c.fee_ngn || 0); }), lo = Math.min.apply(null, fees);
      return radio("aw_pickcat", "aw_pickcat" + i, cat, S.mode === "course" && S.cat === cat, cat, list.length + " course" + (list.length === 1 ? "" : "s"), (lo === Math.max.apply(null, fees) ? "" : "from ") + naira(lo));
    });
    if (p && pkgCats().length) opts.push(radio("aw_pickcat", "aw_pickcatP", "", S.mode === "package", p.name || "Full Package", "One course in every category", naira(p.fee_ngn)));
    var html = '<div role="radiogroup" id="aw_category" tabindex="-1" aria-labelledby="awCatT"><h4 id="awCatT">1. Choose a category</h4><div class="aw-opts">' + opts.join("") + '</div></div><p class="aw-err" id="awe_category"></p>';
    if (S.mode === "package") return html + '<div class="aw-pick"><h4>2. Choose one course in each category</h4><div class="aw-grid">' + pkgCats().map(function (cat) {
      var cur = picked().filter(function (c) { return c.category === cat; })[0];
      return field(pkgKey(cat), esc(cat) + " course", '<select id="aw_' + pkgKey(cat) + '" data-aw-pkgcat="' + esc(cat) + '"><option value="">Choose a course</option>' + S.courses.filter(function (c) { return c.category === cat && c.in_full_package; }).map(function (c) { return '<option value="' + esc(c.code) + '"' + (cur && cur.code === c.code ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join("") + "</select>");
    }).join("") + '</div><p class="aw-help" id="awHow" role="status">' + packHint() + '</p><div id="awExtra">' + extraHtml() + "</div></div>";
    if (!S.cat) return html;
    return html + '<div class="aw-pick"><div role="radiogroup" id="aw_course" tabindex="-1" aria-labelledby="awCourseT"><h4 id="awCourseT">2. Choose your ' + esc(S.cat) + ' course</h4><div class="aw-opts">' + S.courses.filter(function (c) { return c.category === S.cat; }).map(function (c, i) {
      return radio("aw_pickcourse", "aw_pickcourse" + i, c.code, S.picked[0] === c.code, c.name, "", naira(c.fee_ngn), courseIcon(c.name));
    }).join("") + '</div></div><p class="aw-err" id="awe_course"></p></div>';
  }
  // Says how the chosen package courses are taken: one level per intake, or all together.
  var packHint = function () { return window.AHPackage ? esc(window.AHPackage.hint(picked())) : ""; };
  var pkgKey = function (cat) { return "pkg_" + cat.replace(/\W/g, ""); };
  // Optional: more courses with the package, at their own fees.
  function extraHtml() {
    var more = S.courses.filter(function (c) { return S.picked.indexOf(c.code) < 0; }); if (!more.length) return "";
    return '<details class="aw-extra"' + (extras().length || S.extraOpen ? " open" : "") + '><summary>Add extra courses <small>(optional)</small></summary><p class="aw-help">For example, a second course from the same category. Each one is added at its own fee.</p><div class="aw-opts">' + more.map(function (c) {
      var on = S.extra.indexOf(c.code) >= 0;
      return '<label class="aw-opt' + (on ? " on" : "") + '"><input type="checkbox" name="aw_extra" value="' + esc(c.code) + '"' + (on ? " checked" : "") + "><span><b>" + esc(c.name).replace(/\//g, "/<wbr>") + "</b><small>" + esc(c.category) + "</small></span><em>" + naira(c.fee_ngn) + "</em></label>";
    }).join("") + "</div></details>";
  }
  function wireExtra() {
    var box = S.body.querySelector("#awExtra"), d = box && box.querySelector("details"); if (!d) return;
    d.addEventListener("toggle", function () { S.extraOpen = d.open; });
    box.querySelectorAll("[name=aw_extra]").forEach(function (x) { x.onchange = function () { S.extra = S.extra.filter(function (c) { return c !== x.value; }).concat(x.checked ? [x.value] : []); x.closest(".aw-opt").classList.toggle("on", x.checked); showSum(true); }; });
  }
  function courseCardHtml() {
    var it = S.intakes, intakeCtl = it.length > 1 ? '<select id="aw_intake">' + it.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === S.intake ? " selected" : "") + ">" + esc(x.label) + "</option>"; }).join("") + "</select>" : '<b>' + esc((it[0] || {}).label || "") + "</b>";
    var c = picked()[0], choose = S.choose || !c ? chooserHtml()
      : '<div class="aw-chosen">' + courseIcon(c.name) + "<span><b>" + esc(c.name) + "</b><small>" + esc(c.category) + "</small></span><em>" + naira(c.fee_ngn) + '</em></div><button type="button" class="aw-link" id="aw_change">Choose a different course</button>';
    return '<section class="aw-card aw-course"><h3>Your programme</h3>' + choose + '<div class="aw-intake"><span>Intake</span>' + intakeCtl + "</div></section>" + (S.user ? "" : '<p class="aw-help aw-signin">Already applied? <a href="/apply#signin">Sign in to your application</a></p>');
  }
  // Each part is one short step. All parts stay on the page and one is shown at a time, so nothing typed or chosen is lost between steps.
  var PARTS = [["Choose your course", ["category", "course"]], ["About you", ["surname", "firstName", "dob", "gender"]], ["Contact details", ["phone", "whatsappConsent", "state", "address"]], ["Your photo", ["photo", "email", "pw"]]];
  function partErrors(errs, n) { var out = {}, extra = n > 1 ? Q.ask(STEP[n], chosen()).map(function (q) { return q.id; }) : []; Object.keys(errs).forEach(function (k) { if (extra.indexOf(k) >= 0 || PARTS[n - 1][1].indexOf(k) >= 0 || (n === 1 && k.indexOf("pkg_") === 0)) out[k] = errs[k]; }); return out; }
  // The added questions for this step. They depend on the chosen course, so they are drawn again when that changes.
  function drawExtra(n) {
    var box = S.body.querySelector('[data-extra="' + n + '"]'), list = Q.ask(STEP[n], chosen()), sig = list.map(function (q) { return q.id; }).join() || "none";
    if (!box || box.dataset.sig === sig) return;
    keepExtra(); box.innerHTML = Q.html(list, S.form.extra, XO); box.dataset.sig = sig; box.hidden = !list.length;
    box.querySelectorAll("input,textarea").forEach(function (el) { el.addEventListener("change", keepForm); if (el.type !== "checkbox" && el.tagName !== "TEXTAREA") el.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); next(); } }); });
  }
  function keepExtra() { S.form.extra = Q.read(S.body, Q.ask("", chosen()), XO, S.form.extra); return S.form.extra; }
  function showPart(n, moved) {
    if (n > 1) drawExtra(n);
    S.part = n; steps(n, n === 4 && !S.user ? "Photo and account" : PARTS[n - 1][0]);
    S.body.querySelectorAll("[data-part]").forEach(function (x) { x.hidden = Number(x.dataset.part) !== n; });
    var note = S.body.querySelector(".aw-note"); if (note) note.remove();
    footer(S.editing ? [["Save and review →", next, "", "awNext"]] : [[n === 1 ? "Cancel" : "← Back", n === 1 ? close : function () { showPart(n - 1, true); }, "g"], [n === 4 ? "Continue to review →" : "Continue →", next, "", "awNext"]], true);
    if (moved) S.dlg.querySelector("#awTitle").focus({ preventScroll: true }); // screen readers start from the new step
  }
  function next() {
    var btn = S.foot.querySelector("#awNext"), errs = detailErrors(readForm()), mine = partErrors(errs, S.part); keepForm();
    if (Object.keys(mine).length) return S.errs.show(mine);
    if (S.part < 4 && !S.editing) return showPart(S.part + 1, true);
    // Everything is saved together, so an answer missing from an earlier step is asked for there.
    for (var n = 1; n <= 4; n++) { var early = partErrors(errs, n); if (Object.keys(early).length) { S.editing = false; showPart(n); return S.errs.show(early); } }
    return toSummary(btn);
  }
  // Day, month by name, year: the order people here write a date, whatever the phone's own date format is.
  function dobHtml() {
    var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(S.form.dob || "") || [];
    return '<div class="aw-field"><p class="aw-label" id="awDobT">' + Q.word("dob", "Date of birth") + ' <span class="req">*</span></p>' + Q.help("dob") + '<div class="aw-dob" role="group" id="aw_dob" tabindex="-1" aria-labelledby="awDobT">' +
      '<label><small>Day</small><input id="aw_dobD" type="text" inputmode="numeric" autocomplete="bday-day" maxlength="2" value="' + esc(d[3] ? Number(d[3]) : "") + '"></label>' +
      '<label><small>Month</small><select id="aw_dobM" autocomplete="bday-month"><option value="">Month</option>' + MONTHS.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (Number(d[2]) === i + 1 ? " selected" : "") + ">" + m + "</option>"; }).join("") + "</select></label>" +
      '<label><small>Year</small><input id="aw_dobY" type="text" inputmode="numeric" autocomplete="bday-year" maxlength="4" value="' + esc(d[1] || "") + '"></label></div><p class="aw-err" id="awe_dob"></p></div>';
  }
  function readDob() {
    var p = ["Y", "M", "D"].map(function (k) { var el = S.body.querySelector("#aw_dob" + k); return el ? el.value.trim() : null; });
    if (p[0] === null) return S.form.dob || "";
    return /^\d{4}$/.test(p[0]) && p[1] && /^\d{1,2}$/.test(p[2]) ? p[0] + "-" + ("0" + p[1]).slice(-2) + "-" + ("0" + p[2]).slice(-2) : "";
  }
  var FACE = "M12 12.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 21c.6-4 3.700-5.800 7.500-5.800s6.900 1.800 7.500 5.800";
  function detailsStep(part, editing) {
    S.editing = !!editing; if (editing && part === 1) S.choose = true;
    var f = S.form, signedIn = !!S.user;
    S.body.innerHTML = '<div class="aw-part" data-part="1">' + courseCardHtml() + '</div><div class="aw-part" data-part="2" hidden><section class="aw-card"><p class="aw-help">Use your names exactly as they should appear on your letters and certificates.</p><div class="aw-grid">' +
      field("surname", "Surname", inp("surname", "text", "family-name", ' maxlength="60"')) +
      field("firstName", "First name", inp("firstName", "text", "given-name", ' maxlength="60"')) +
      field("otherNames", "Other names", inp("otherNames", "text", "additional-name", ' maxlength="80"'), false) +
      dobHtml() +
      '<div class="aw-field"><p class="aw-label" id="awGenderT">' + Q.word("gender", "Gender") + ' <span class="req">*</span></p>' + Q.help("gender") + '<div class="aw-two" role="radiogroup" id="aw_gender" tabindex="-1" aria-labelledby="awGenderT">' + ["Female", "Male"].map(function (g) { return radio("aw_gender_pick", "aw_gender" + g, g, f.gender === g, g); }).join("") + '</div><p class="aw-err" id="awe_gender"></p></div>' +
      '</div><div class="aw-grid" data-extra="2" hidden></div></section></div><div class="aw-part" data-part="3" hidden><section class="aw-card"><p class="aw-help">We use these to reach you about your application, payment and admission.</p><div class="aw-grid">' +
      field("phone", "WhatsApp number", inp("phone", "tel", "tel", ' inputmode="tel" placeholder="08012345678" maxlength="20"')) +
      '<div class="aw-field wide"><label class="aw-check" for="aw_whatsappConsent"><input id="aw_whatsappConsent" type="checkbox"' + ((typeof f.whatsappConsent === "boolean" ? f.whatsappConsent : f.whatsapp_consent) ? " checked" : "") + '><span><b>Use this WhatsApp number for my application updates.</b> AH Consult may send payment notices, admission updates and practical guidance to this number.</span></label><p class="aw-err" id="awe_whatsappConsent"></p></div>' +
      field("state", "State of residence", '<select id="aw_state"><option value="">Select state</option>' + STATES.map(function (x) { return "<option" + (f.state === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select>") +
      field("address", "Home address", '<textarea id="aw_address" rows="2" autocomplete="street-address" maxlength="300">' + esc(f.address || "") + "</textarea>", true, true) +
      '</div><div class="aw-grid" data-extra="3" hidden></div></section></div><div class="aw-part" data-part="4" hidden>' +
      '<section class="aw-card"><h3>' + Q.word("photo", "Passport photograph") + '</h3>' + Q.help("photo") + '<div class="aw-photo"><div class="aw-photo-box" id="awPhotoBox">' + (S.photoUrl ? '<img src="' + S.photoUrl + '" alt="Your passport photograph">' : S.app && S.app.passport_path ? '<span>Saved</span>' : svg(FACE, "aw-face")) + '</div><div>' +
      '<div class="aw-photo-btns"><label class="aw-upload" for="aw_photo">' + (S.photo || (S.app && S.app.passport_path) ? "Change photo" : "Upload photo") + '</label><input id="aw_photo" type="file" accept="image/jpeg,image/png" class="aw-file">' +
      '<label class="aw-upload aw-camera" for="aw_camera">Take a photo</label><input id="aw_camera" type="file" accept="image/jpeg,image/png" capture="user" class="aw-file aw-camera"></div>' +
      '<p class="aw-help" id="awPhotoInfo">' + (S.photo ? "Ready · " + Math.max(1, Math.round(S.photo.size / 1024)) + " KB" : S.app && S.app.passport_path ? "Your saved photo will be used. Upload a new one to replace it." : "JPEG or PNG, up to 15 MB. We make it smaller for you.") + '</p><p class="aw-err" id="awe_photo"></p></div></div>' +
      '<ul class="aw-tips"><li class="yes">Face the camera, plain background, good light</li><li class="no">No sunglasses, filters or other people</li></ul></section><section class="aw-card aw-grid" data-extra="4" hidden></section>' +
      (signedIn ? '<section class="aw-card aw-signed"><p>Signed in as <b>' + esc(S.user.email) + '</b>. Your application is saved to this account.</p></section>'
        : '<section class="aw-card"><h3>Create your account</h3><p class="aw-help">You will use this email address and password to follow your application, pay and open your student profile.</p><div class="aw-grid">' +
          field("email", "Email address", inp("email", "email", "email", ' maxlength="254"')) +
          field("pw", "Password", '<div class="aw-pw"><input id="aw_pw" type="password" autocomplete="new-password" minlength="8" maxlength="72"><button type="button" class="aw-eye" data-aw-eye="aw_pw">Show</button></div><div class="aw-meter"><i id="awMeter"></i></div><p class="aw-help" id="awMeterText">At least 8 characters, with letters and numbers. Select Show to check it.</p>') +
          '</div><p class="aw-help">Already have an account? Enter your existing password here and we will sign you in.</p></section>') + "</div>";
    S.errs.reset(); wireCourse(); wireDetails(); showPart(part || 1, !!editing || part > 1);
  }
  // Choosing another course redraws only the programme card: the rest of the form, the password and the place on the page stay as they are.
  function redrawCourse(focusId) {
    var old = S.body.querySelector(".aw-course"), box = document.createElement("div"); box.innerHTML = courseCardHtml(); old.replaceWith(box.firstElementChild);
    wireCourse(); var el = S.body.querySelector("#" + focusId); if (el) el.focus({ preventScroll: true });
  }
  function wireCourse() {
    var b = S.body.querySelector(".aw-course");
    var it = b.querySelector("#aw_intake"), change = b.querySelector("#aw_change");
    if (it) it.onchange = function () { S.intake = it.value; };
    if (change) change.onclick = function () { S.choose = true; redrawCourse("aw_category"); showSum(true); };
    b.querySelectorAll("[name=aw_pickcat]").forEach(function (r) { r.onchange = function () {
      S.mode = r.value ? "course" : "package"; S.cat = r.value; S.picked = []; S.extra = []; S.extraOpen = false; redrawCourse(r.id); showSum(true);
      var p = S.body.querySelector(".aw-pick"); if (p) p.scrollIntoView({ block: "nearest" });   // the courses may open below the screen on a phone
    }; });
    b.querySelectorAll("[name=aw_pickcourse]").forEach(function (r) { r.onchange = function () {
      S.picked = [r.value]; showSum(true); b.querySelectorAll("[name=aw_pickcourse]").forEach(function (x) { x.closest(".aw-opt").classList.toggle("on", x.checked); });
    }; });
    b.querySelectorAll("[data-aw-pkgcat]").forEach(function (sel) { sel.onchange = function () { var catName = sel.dataset.awPkgcat; S.picked = picked().filter(function (c) { return c.category !== catName; }).map(function (c) { return c.code; }).concat(sel.value ? [sel.value] : []); S.extra = S.extra.filter(function (c) { return c !== sel.value; }); b.querySelector("#awExtra").innerHTML = extraHtml(); b.querySelector("#awHow").innerHTML = packHint(); wireExtra(); showSum(true); }; });
    wireExtra();
  }
  function wireDetails() {
    var b = S.body;
    b.querySelectorAll("input,select,textarea").forEach(function (el) { el.addEventListener("change", keepForm); });
    b.querySelectorAll("[data-aw-eye]").forEach(function (x) { x.onclick = function () { var i = b.querySelector("#" + x.dataset.awEye); i.type = i.type === "password" ? "text" : "password"; x.textContent = i.type === "password" ? "Show" : "Hide"; }; });
    b.querySelectorAll("input:not([type=checkbox]):not([type=file])").forEach(function (el) { el.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); next(); } }); });
    b.querySelectorAll("[name=aw_gender_pick]").forEach(function (r) { r.addEventListener("change", function () { b.querySelectorAll("[name=aw_gender_pick]").forEach(function (x) { x.closest(".aw-opt").classList.toggle("on", x.checked); }); }); });
    var pw = b.querySelector("#aw_pw");
    if (pw) pw.oninput = function () { var v = pw.value, sc = (v.length >= 8) + (v.length >= 12) + (/[A-Za-z]/.test(v) && /\d/.test(v)) + (/[^A-Za-z0-9]/.test(v)); b.querySelector("#awMeter").style.width = (sc * 25) + "%"; b.querySelector("#awMeter").dataset.s = sc; b.querySelector("#awMeterText").textContent = ["At least 8 characters, with letters and numbers.", "Weak", "Fair", "Good", "Strong"][sc]; };
    ["#aw_photo", "#aw_camera"].forEach(function (id) { var file = b.querySelector(id); file.onchange = async function () {
      var fl = file.files && file.files[0], info = b.querySelector("#awPhotoInfo"); if (!fl) return;
      S.errs.set("photo", ""); info.innerHTML = '<span class="aw-spin" aria-hidden="true"></span>Preparing your photo…';
      try {
        var blob = await window.AHPassport.compress(fl);
        if (S.photoUrl) URL.revokeObjectURL(S.photoUrl);
        S.photo = blob; S.photoUrl = URL.createObjectURL(blob);
        b.querySelector("#awPhotoBox").innerHTML = '<img src="' + S.photoUrl + '" alt="Your passport photograph">';
        info.textContent = "Ready · " + Math.max(1, Math.round(blob.size / 1024)) + " KB, " + blob.width + " × " + blob.height + " pixels, sharp.";
        b.querySelector(".aw-upload").textContent = "Change photo"; S.errs.set("photo", "");
      } catch (e) { file.value = ""; info.textContent = "Choose another JPEG or PNG photo."; S.photo = null; S.errs.set("photo", e.message); }
    }; });
  }
  function readForm() {
    var b = S.body, v = function (id) { var el = b.querySelector("#aw_" + id); return el ? String(el.value || "").trim() : (S.form[id] || ""); };
    var consent = b.querySelector("#aw_whatsappConsent");
    return { surname: v("surname"), firstName: v("firstName"), otherNames: v("otherNames"), email: (S.user ? S.user.email : v("email")).toLowerCase(), phone: ngPhone(v("phone")),
      whatsappConsent: consent ? consent.checked : !!S.form.whatsappConsent, dob: readDob(), gender: (b.querySelector("[name=aw_gender_pick]:checked") || { value: b.querySelector("#aw_gender") ? "" : S.form.gender || "" }).value, state: v("state"), address: v("address") };
  }
  function keepForm() {
    if (!S.body || !S.body.querySelector("#aw_surname")) return;
    S.form = Object.assign({}, S.form, readForm()); keepExtra();
    try { sessionStorage.setItem(FORM_KEY, JSON.stringify(S.form)); } catch (_) { /* private mode */ }
  }
  function detailErrors(f) {
    var e = {};
    if (!f.surname) e.surname = "Enter your surname."; if (!f.firstName) e.firstName = "Enter your first name.";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = "Enter a valid email address.";
    if (!/^(\+234|0)[789][01]\d{8}$/.test(f.phone)) e.phone = "Enter a valid Nigerian WhatsApp number, e.g. 08012345678.";
    if (!f.dob) e.dob = "Enter your date of birth. Use four figures for the year."; else if (!validDob(f.dob)) e.dob = "Applicants must be at least 16 years old. Enter a valid date of birth.";
    if (["Male", "Female"].indexOf(f.gender) < 0) e.gender = "Select your gender.";
    if (STATES.indexOf(f.state) < 0) e.state = "Select your state.";
    if (f.address.length < 3) e.address = "Enter your home address.";
    if (!f.whatsappConsent) e.whatsappConsent = "Confirm that we may contact this WhatsApp number about your application.";
    if (!S.photo && !(S.app && S.app.passport_path)) e.photo = "Upload your passport photograph.";
    if (!S.user) {
      var pw = S.body.querySelector("#aw_pw").value;
      if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) e.pw = "Use at least 8 characters with letters and numbers.";
    }
    Object.assign(e, Q.errors(Q.ask("", chosen()), keepExtra()));
    if (!selectionValid()) {
      if (S.choose && S.mode === "package") pkgCats().forEach(function (cat) { var has = picked().some(function (c) { return c.category === cat; }); if (S.picked.length < pkgNeed() ? !has : has) e[pkgKey(cat)] = has ? "This package covers " + pkgNeed() + " courses. Clear one." : "Choose your " + cat + " course."; });
      else if (S.choose && !S.cat) e.category = "Choose a category to see its courses.";
      else e.course = "Choose your course.";
    }
    return e;
  }
  async function signInOrUp(f, btn) {
    var pw = S.body.querySelector("#aw_pw").value, name = [f.firstName, f.otherNames, f.surname].filter(Boolean).join(" ");
    busy(btn, "Creating your account…");
    var up = await sb.auth.signUp({ email: f.email, password: pw, options: { emailRedirectTo: new URL("/apply", location.href).href, data: { full_name: name, phone: f.phone } } });
    var m = up.error ? String(up.error.message || "") : "";
    if (up.error && /already registered|already been registered|exists/i.test(m)) {
      busy(btn, "Signing you in…");
      var si = await sb.auth.signInWithPassword({ email: f.email, password: pw });
      if (si.error) throw new Error('This email already has an account, and that password does not match it. Enter your existing password, or <a href="/forgot-password?next=apply">reset your password</a>.');
      S.user = si.data.user; await loadMine(); return;
    }
    if (up.error) throw new Error(/rate limit|too many/i.test(m) ? "Too many attempts. Please wait a few minutes and try again." : /password/i.test(m) ? "Choose a stronger password: " + esc(m) : esc(m));
    if (!up.data.session) throw new Error("Your account was created. Check your inbox for the confirmation link, then sign in at the application page to continue.");
    S.user = up.data.session.user; S.app = null;
  }
  async function toSummary(btn) {
    var f = readForm();
    S.form = Object.assign({}, S.form, f); keepForm();
    try {
      if (!S.user) await signInOrUp(f, btn);
      if (S.app && S.app.status && S.app.status !== "draft") { idle(btn); return existingStep(); }
      busy(btn, "Saving your application…");
      if (!S.app || S.app.status !== "draft" || S.app.intake_id !== S.intake) {
        var st = await sb.rpc("start_application", { p_intake: S.intake });
        if (st.error) throw new Error(esc(friendly(st.error.message)));
        S.app = st.data;
      }
      var path = S.app.passport_path;
      if (S.photo) {
        busy(btn, "Saving your photo…");
        path = S.user.id + "/" + S.app.id + "/passport.jpg";
        var upl = await sb.storage.from("passports").upload(path, S.photo, { contentType: "image/jpeg", upsert: true });
        if (upl.error) throw new Error("Your photo could not be saved: " + esc(upl.error.message));
      }
      var form = { surname: f.surname, firstName: f.firstName, otherNames: f.otherNames, phone: f.phone, whatsappConsent: f.whatsappConsent, dob: f.dob, gender: f.gender, state: f.state, address: f.address, education: S.form.education || "", occupation: S.form.occupation || "", skills: S.form.skills || "", laptop: S.form.laptop || "", battery: S.form.battery || "" };
      var sv = await sb.rpc("save_application_form", { p_app: S.app.id, p_form: form, p_passport: path });
      if (sv.error) throw new Error(esc(friendly(sv.error.message)));
      S.app = Object.assign({}, S.app, sv.data || {}, { form_data: form, passport_path: path });
      S.app.extra_answers = await Q.save(sb, S.app, picked(), S.form.extra || {});
      // The application page (apply.html) picks up exactly where this window stops.
      try {
        localStorage.setItem("ahct_draft_" + S.app.id, JSON.stringify(form));
        localStorage.setItem("ahct_flow_" + S.user.id, JSON.stringify({ n: 3, intake: S.intake, mode: S.mode === "package" ? "pkg" : "cat", cat: S.mode === "package" ? "" : S.cat, picked: S.picked.slice(), extra: extras().map(function (c) { return c.code; }), appId: S.app.id }));
        sessionStorage.removeItem(FORM_KEY);
      } catch (_) { /* storage unavailable */ }
      summaryStep();
    } catch (err) { idle(btn); say(err.message); }
  }

  // ---------- step 2: summary ----------
  async function summaryStep() {
    S.editing = false; steps(5, "Check and pay");
    if (!S.photoUrl && S.app && S.app.passport_path) { try { var su = await sb.storage.from("passports").createSignedUrl(S.app.passport_path, 1800); if (su.data) S.photoUrl = su.data.signedUrl; } catch (_) { /* preview only */ } }
    var f = S.app.form_data || S.form, it = S.intakes.filter(function (x) { return x.id === S.intake; })[0], p = pkg();
    var rows = chosen().map(function (c, i) { return '<li><span><b>' + esc(c.name) + "</b><small>" + esc(c.category) + "</small></span><b>" + (p && i < S.picked.length ? "Included" : naira(c.fee_ngn)) + "</b></li>"; }).join("");
    var said = function (step) { var ids = Q.ask(step, chosen()).map(function (q) { return q.id; }); return (S.app.extra_answers || []).filter(function (a) { return ids.indexOf(a.id) >= 0; }).map(function (a) { return [esc(a.label), Q.text(a)]; }); }, others = said("photo");
    var dl = function (list) { return '<dl class="aw-sum">' + list.map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd></div>"; }).join("") + "</dl>"; };
    var head = function (title, part, label) { return '<div class="aw-sum-head"><h3>' + title + '</h3><button type="button" class="aw-link" data-aw-edit="' + part + '" aria-label="' + label + '">Edit</button></div>'; };
    S.body.innerHTML = '<section class="aw-card">' + head(p ? esc(p.name) : "Course", 1, "Edit course") + '<p class="aw-help">Intake: <b>' + esc(it ? it.label : "") + '</b></p><ul class="aw-lines">' + rows + '</ul><div class="aw-total"><span>Total to pay</span><b>' + naira(total()) + "</b></div></section>" +
      '<section class="aw-card">' + head("About you", 2, "Edit about you") + '<div class="aw-sum-person"><div>' + (S.photoUrl ? '<img src="' + esc(S.photoUrl) + '" alt="Your passport photograph">' : '<div class="aw-photo-box"><span>Photo saved</span></div>') + '<button type="button" class="aw-link" data-aw-edit="4" aria-label="Change photo">Change</button></div>' +
      dl([["Full name", [f.firstName, f.otherNames, f.surname].filter(Boolean).join(" ")], ["Date of birth", longDate(f.dob)], ["Gender", f.gender]].concat(said("about"))) + "</div></section>" +
      '<section class="aw-card">' + head("Contact details", 3, "Edit contact details") + dl([["Email", S.user.email], ["WhatsApp", f.phone], ["State", f.state], ["Address", f.address]].concat(said("contact"))) + "</section>" +
      (others.length ? '<section class="aw-card">' + head("Other answers", 4, "Edit other answers") + dl(others) + "</section>" : "") +
      '<section class="aw-card"><label class="aw-check" for="aw_confirm"><input type="checkbox" id="aw_confirm"><span>I confirm these details are correct. I understand my application is submitted automatically once my payment is verified.</span></label></section>';
    S.body.querySelectorAll("[data-aw-edit]").forEach(function (b) { b.onclick = function () { detailsStep(Number(b.dataset.awEdit), true); }; });
    footer([["← Back", function () { detailsStep(4); }, "g"], ["Make payment", makePayment, "", "awPay"]], true);
    var pay = S.foot.querySelector("#awPay"); pay.disabled = true;
    S.body.querySelector("#aw_confirm").onchange = function (e) { pay.disabled = !e.target.checked; };
    S.dlg.querySelector("#awTitle").focus({ preventScroll: true });
  }
  async function makePayment(e) {
    var btn = e.currentTarget; busy(btn, "Preparing secure payment…");
    var p = pkg();
    var r = await call("create-application", { applicationId: S.app.id, intakeId: S.intake, courseCodes: S.picked.slice(), extraCodes: extras().map(function (c) { return c.code; }), packageCode: p ? p.code : null, key: uid(), returnUrl: new URL("payment-success", location.href).href });
    if (!r.ok) { idle(btn); return say(esc(friendly(r.error || "We could not prepare your payment. Please try again."))); }
    S.app = r.application || S.app;
    if (S.app.status !== "pending_payment" && S.app.status !== "draft") return verifyDone();
    paymentStep();
  }

  // ---------- payment ----------
  function copy(value, what) { return ' <button type="button" class="aw-copy" data-aw-copy="' + esc(value) + '" aria-label="Copy the ' + esc(what) + '">Copy</button>'; }
  function wireCopy() {
    S.body.querySelectorAll("[data-aw-copy]").forEach(function (b) {
      b.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(b.dataset.awCopy) : Promise.reject()).then(function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 2500); }, function () { b.textContent = "Copy it by hand"; }); };
    });
  }
  function paymentStep(notice) {
    steps(5, "Make your payment");
    var a = S.app, gateway = !!a.pay_url, amount = Number(a.total_ngn || total());
    var row = function (label, shown, value) { return "<div><dt>" + label + "</dt><dd>" + esc(shown) + (value ? copy(value, label.toLowerCase()) : "") + "</dd></div>"; };
    S.body.innerHTML = (notice ? '<div class="aw-note i" role="status">' + notice + "</div>" : "") +
      '<section class="aw-card aw-pay"><div class="aw-total big"><span>Amount to pay</span><b>' + naira(amount) + (gateway ? "" : copy(amount, "amount")) + "</b></div>" +
      (gateway
        ? '<ol class="aw-how"><li>Select <b>Pay securely online</b>. The payment page opens in a new tab.</li><li>Finish the payment there. Keep this window open.</li><li>Come back here and select <b>Verify payment</b>.</li></ol><a class="aw-btn" href="' + esc(a.pay_url) + '" target="_blank" rel="noopener" id="awGateway">Pay securely online</a>'
        : '<dl class="aw-bank">' + row("Bank", a.pay_bank || "Shown after setup") + row("Account number", a.pay_account || "—", a.pay_account) + row("Payment reference", a.pay_reference || "—", a.pay_reference) + "</dl>" +
          '<ol class="aw-how"><li>Transfer the exact amount to this account.</li><li>Put the payment reference in the transfer description, so we can match your payment.</li><li>Come back here and select <b>Verify payment</b>. We tell the accounts office, who confirm it.</li></ol>') +
      '<p class="aw-help" id="awPayState" role="status"></p></section>' +
      '<section class="aw-card aw-signed"><p>Your application is saved. You can close this window and continue later from <a href="/apply">your application profile</a>.</p></section>';
    wireCopy();
    footer([["Open my application profile", function () { location.href = "/apply"; }, "g"], ["Verify payment", verifyPayment, "", "awVerify"]]);
  }
  async function refreshApp() { var r = await sb.from("applications").select("*").eq("id", S.app.id).single(); if (!r.error && r.data) S.app = r.data; return S.app; }
  var paidish = function (a) { return a && (a.status === "paid" || a.status === "submitted" || a.status === "under_review" || a.admission_decision === "approved"); };
  async function verifyPayment(e) {
    var btn = e.currentTarget, state = S.body.querySelector("#awPayState"), problem = ""; busy(btn, "Checking your payment…");
    if (S.app.pay_url) { var v = await call("verify-payment", { applicationId: S.app.id }); if (!v.ok && v.error && !/not.*(paid|confirmed|complete)/i.test(v.error)) problem = friendly(v.error); }
    else { var c = await sb.rpc("claim_payment", { p_app: S.app.id }); if (c.error) problem = "We could not send your payment notice. Please try again."; }
    await refreshApp();
    if (paidish(S.app)) return verifyDone();
    idle(btn);
    state.textContent = problem || (S.app.pay_url ? "Your payment is not confirmed yet. If you have just paid, wait a minute and select Verify payment again."
      : "Thank you. The accounts office has been notified and will confirm your transfer. You will see the update in your application profile; you can also check again here.");
  }

  // ---------- verified, open the profile ----------
  async function verifyDone() {
    steps(6, "Payment verified"); showSum(false);
    loading("Payment verified. Submitting your application…");
    try { if (S.app.status === "paid") { var s = await sb.rpc("submit_application", { p_app: S.app.id }); if (!s.error && s.data) S.app = s.data; } } catch (_) { /* the profile page retries */ }
    try { localStorage.removeItem("ahct_draft_" + S.app.id); localStorage.removeItem("ahct_flow_" + S.user.id); } catch (_) { /* ignore */ }
    var sent = !!S.app.student_id;
    S.body.innerHTML = '<div class="aw-done"><div class="aw-done-icon">' + svg("M5 12.500l4.500 4.500L19 7.500", "aw-tick") + "</div><h3>" + (sent ? "Your application is submitted" : "Your payment is verified") + "</h3><p>" + (sent ? "Your payment is verified and we have your application." : "Open your application profile to finish submitting your application.") + "</p>" +
      (sent ? '<div class="aw-id"><span>Your student ID</span><b>' + esc(S.app.student_id) + "</b>" + copy(S.app.student_id, "student ID") + "</div>" : "") +
      '<div class="aw-next"><h4>What happens next</h4><ol class="aw-how"><li>The admissions office reviews your application.</li><li>Their decision appears in your application profile.</li><li>Once you are admitted, your classes open in the Student Portal.</li></ol></div></div>';
    wireCopy(); footer([["Open my application profile", function () { location.href = "/apply"; }, ""]]); S.dlg.querySelector("#awTitle").focus({ preventScroll: true });
  }

  // ---------- existing applicant / status check ----------
  function existingStep() {
    S.mode = "course"; S.picked = []; S.extra = []; S.choose = false;   // the course clicked just now is not the one already applied for
    steps(5, "Your application", true);
    var a = S.app || {}, label = a.admission_decision === "approved" ? "Admitted" : a.status === "pending_payment" ? "Awaiting payment" : a.status === "paid" ? "Payment verified" : a.status === "submitted" || a.status === "under_review" ? "Under review" : a.status || "In progress";
    S.body.innerHTML = '<section class="aw-card"><p class="aw-eyebrow">SIGNED IN AS ' + esc(S.user.email) + '</p><h3>You already have an application</h3><div class="aw-status"><span>Status</span><b>' + esc(label) + "</b></div>" +
      (a.total_ngn ? '<div class="aw-status"><span>Amount</span><b>' + naira(a.total_ngn) + "</b></div>" : "") +
      '<p class="aw-help">One application is open per intake. Continue it below, or open your application profile for everything else.</p></section>';
    var btns = [["Open my application profile", function () { location.href = "/apply"; }, a.status === "pending_payment" ? "g" : ""]];
    if (a.status === "pending_payment") btns.push(["Continue to payment", function () { paymentStep(); }, ""]);
    footer(btns);
  }
  async function statusStep() {
    if (S.user) { await loadMine(); if (S.app && S.app.status !== "draft") return existingStep(); }
    steps(1, "Check your payment status", true);
    S.body.innerHTML = S.user
      ? '<section class="aw-card"><h3>No submitted application yet</h3><p class="aw-help">You are signed in as <b>' + esc(S.user.email) + '</b>, but there is no application awaiting or past payment. Choose a course and select <b>Apply now</b> to start.</p></section>'
      : '<section class="aw-card"><h3>Sign in to see your payment status</h3><p class="aw-help">Use the email address and password you created when you applied.</p><div class="aw-grid">' +
        field("semail", "Email address", '<input id="aw_semail" type="email" autocomplete="username">') +
        field("spw", "Password", '<div class="aw-pw"><input id="aw_spw" type="password" autocomplete="current-password"><button type="button" class="aw-eye" data-aw-eye="aw_spw">Show</button></div>') +
        '</div><p class="aw-help"><a href="/forgot-password?next=apply">Forgot your password?</a></p></section>';
    var eye = S.body.querySelector("[data-aw-eye]"); if (eye) eye.onclick = function () { var i = S.body.querySelector("#aw_spw"); i.type = i.type === "password" ? "text" : "password"; eye.textContent = i.type === "password" ? "Show" : "Hide"; };
    footer(S.user ? [["Close", close, "g"]] : [["Close", close, "g"], ["Check status", async function (e) {
      var btn = e.currentTarget, em = S.body.querySelector("#aw_semail").value.trim(), pw = S.body.querySelector("#aw_spw").value;
      if (!/^\S+@\S+\.\S+$/.test(em) || !pw) return say("Enter your email address and password.");
      busy(btn, "Signing in…");
      var r = await sb.auth.signInWithPassword({ email: em, password: pw });
      if (r.error) { idle(btn); return say(/invalid/i.test(r.error.message) ? "Email or password is incorrect." : esc(r.error.message)); }
      S.user = r.data.user; statusStep();
    }, ""]]);
    S.body.querySelectorAll("input").forEach(function (i) { i.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { var b = S.foot.querySelector(".aw-btn:not(.g)"); if (b) b.click(); } }); });
  }

  function footer(list, pair) {
    S.foot.innerHTML = ""; S.foot.classList.toggle("pair", !!pair); // short labels sit side by side on phones
    list.forEach(function (x) {
      var b = document.createElement("button"); b.type = "button"; b.className = "aw-btn" + (x[2] ? " " + x[2] : ""); b.innerHTML = esc(x[0]); if (x[3]) b.id = x[3];
      b.onclick = x[1]; S.foot.appendChild(b);
    });
  }

  window.AHApplyWindow = { open: open };
})();
