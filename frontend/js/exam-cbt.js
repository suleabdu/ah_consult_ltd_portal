/* =============================================================================
   js/exam-cbt.js  -  the exam screen used by /exams (V20.16)

   One question at a time (or all on one page), Previous / Next, "Mark for review",
   a question map with a key, a check page before submitting, keyboard keys, a text
   size control and pictures in questions. It only moves around the paper: answers,
   saving, the clock and submitting stay in js/pages/exams.js.
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var LETTERS = "ABCDEFGHIJKL";
  // The options in the order this candidate sees them. Values stay the original option numbers.
  function order(q) {
    var n = (q.options || []).length, o = q.option_order;
    var ok = Array.isArray(o) && o.length === n && o.slice().sort(function (a, b) { return a - b; }).every(function (v, i) { return v === i; });
    return ok ? o : (q.options || []).map(function (_, i) { return i; });
  }
  function optionsHtml(q, i, a) {
    var many = q.kind === "multiple";
    return (many ? '<p class="sub ex-hint">Select all that apply.</p>' : "") + '<div class="ex-opts" role="' + (many ? "group" : "radiogroup") + '" aria-labelledby="q' + i + '">' + order(q).map(function (k, n) {
      var on = many ? Array.isArray(a) && a.indexOf(k) >= 0 : a === k;
      return '<label class="ex-opt"><input type="' + (many ? "checkbox" : "radio") + '" name="ans_' + esc(q.id) + '" value="' + k + '"' + (on ? " checked" : "") + '><b class="ex-opt-key" aria-hidden="true">' + LETTERS[n] + "</b><span>" + esc(q.options[k]) + "</span></label>";
    }).join("") + "</div>";
  }
  function pictureHtml(q) {
    if (!q.image_path && !q.image_url) return "";
    return '<figure class="ex-pic" data-pic="' + esc(q.id) + '"><button type="button" class="ex-pic-open" title="Open the picture larger"><img src="' + esc(q.image_url || "") + '" alt="' + esc(q.image_alt || "Picture for this question") + '"></button>' +
      '<figcaption>Select the picture to make it larger.</figcaption><p class="ex-pic-bad" hidden>The picture did not load. <button type="button" class="btn g s" data-pic-again>Load it again</button></p></figure>';
  }
  var KEY = '<ul class="ex-key" aria-label="What the colours mean"><li><i class="is-done"></i>Answered</li><li><i class="is-seen"></i>Not answered</li><li><i class="is-marked"></i>Marked for review</li><li><i></i>Not opened</li></ul>';
  function size(root, step) {
    var n = 0; try { n = Number(localStorage.getItem("ahct_exam_text")) || 0; } catch (e) { /* private mode */ }
    if (step) { n = Math.max(-1, Math.min(3, n + step)); try { localStorage.setItem("ahct_exam_text", n); } catch (e) { /* private mode */ } }
    root.style.setProperty("--ex-size", String(1 + n * 0.14));
  }

  // o: root, questions, layout, state {review,seen,at}, answered(q), finish(), changed(), pictures() -> promise of {id: url}
  function mount(o) {
    var root = o.root, qs = o.questions, single = o.layout !== "all", st = o.state || {}, ids = qs.map(function (q) { return q.id; });
    var real = function (l) { return (Array.isArray(l) ? l : []).filter(function (x) { return ids.indexOf(x) >= 0; }); };
    var marked = real(st.review), seen = real(st.seen), sheet = root.querySelector(".ex-sheet"), upload = root.querySelector(".ex-upload");
    var pages = [].slice.call(sheet.querySelectorAll(".ex-q[data-qid]")); if (upload) pages.push(upload);
    var at = Math.max(0, ids.indexOf(st.at)), end = pages.length;
    root.classList.toggle("ex-single", single); size(root, 0);
    var bar = document.createElement("div"); bar.className = "ex-step"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Move between questions");
    bar.innerHTML = '<button type="button" class="btn g" data-prev>Previous</button><button type="button" class="btn g ex-mark" data-mark aria-pressed="false">Mark for review</button><button type="button" class="btn" data-next>Next</button>';
    var check = document.createElement("section"); check.className = "ex-check-page"; check.hidden = true; check.setAttribute("aria-labelledby", "exCheckTitle");
    if (single) { sheet.insertBefore(check, sheet.querySelector(".ex-end")); sheet.appendChild(bar); }
    else pages.forEach(function (p) { if (!p.dataset.qid) return; var b = document.createElement("button"); b.type = "button"; b.className = "btn g s ex-mark"; b.dataset.markq = p.dataset.qid; p.querySelector(".ex-q-head").appendChild(b); });

    function has(l, id) { return l.indexOf(id) >= 0; }
    function toggle(id) { if (!id) return; if (has(marked, id)) marked.splice(marked.indexOf(id), 1); else marked.push(id); refresh(); o.changed(); }
    function counts() { var d = qs.filter(o.answered).length; return { done: d, left: qs.length - d, marked: marked.length }; }
    function checkHtml() {
      var c = counts(), list = function (title, items) { return items.length ? "<h3>" + title + '</h3><div class="ex-check-list">' + items.map(function (i) { return '<button type="button" class="btn g s" data-goto="' + i + '">Question ' + (i + 1) + "</button>"; }).join("") + "</div>" : ""; };
      var idx = function (f) { return qs.map(function (q, i) { return i; }).filter(function (i) { return f(qs[i]); }); };
      return '<h2 id="exCheckTitle" tabindex="-1">Check your answers</h2><dl class="ex-check-sum"><div><dt>Answered</dt><dd>' + c.done + "</dd></div><div><dt>Not answered</dt><dd>" + c.left + "</dd></div><div><dt>Marked for review</dt><dd>" + c.marked + "</dd></div></dl>" +
        (!c.left && !c.marked ? "<p>You have answered every question.</p>" : "") + list("Not answered", idx(function (q) { return !o.answered(q); })) + list("Marked for review", idx(function (q) { return has(marked, q.id); }));
    }
    function refresh() {
      qs.forEach(function (q, i) {
        var a = root.querySelector('[data-nav="' + q.id + '"]'), done = o.answered(q), m = has(marked, q.id), s = has(seen, q.id), here = single && i === at;
        if (a) {
          a.classList.toggle("is-done", done); a.classList.toggle("is-marked", m); a.classList.toggle("is-seen", s && !done); a.classList.toggle("is-at", here);
          if (here) a.setAttribute("aria-current", "step"); else a.removeAttribute("aria-current");
          a.setAttribute("aria-label", "Question " + (i + 1) + ", " + (done ? "answered" : s ? "not answered" : "not opened") + (m ? ", marked for review" : ""));
        }
        var b = root.querySelector('[data-markq="' + q.id + '"]'); if (b) label(b, m);
      });
      if (!single) return;
      var q = qs[at]; bar.querySelector("[data-mark]").hidden = !q; if (q) label(bar.querySelector("[data-mark]"), has(marked, q.id));
      if (at === end) check.innerHTML = checkHtml();
    }
    function label(b, on) { b.setAttribute("aria-pressed", on ? "true" : "false"); b.textContent = on ? "Marked ✓" : "Mark for review"; b.classList.toggle("is-on", on); }
    function show(i, quiet) {
      if (!single) { var p = pages[i]; if (p) p.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      at = Math.max(0, Math.min(end, i));
      pages.forEach(function (p, k) { p.hidden = k !== at; });
      check.hidden = at !== end; sheet.querySelector(".ex-end").hidden = at !== end;
      if (qs[at] && !has(seen, qs[at].id)) seen.push(qs[at].id);
      bar.querySelector("[data-prev]").disabled = at === 0;
      var next = bar.querySelector("[data-next]"); next.hidden = at === end; next.textContent = at === end - 1 ? "Check and finish" : "Next";
      refresh();
      if (quiet) return;
      var work = root.querySelector(".ex-work"), top = work.getBoundingClientRect().top; if (top < 0 || top > innerHeight / 2) window.scrollBy(0, top);
      var head = at === end ? check.querySelector("h2") : pages[at].querySelector(".ex-q-text"); if (head) { head.setAttribute("tabindex", "-1"); head.focus({ preventScroll: true }); }
      o.changed();
    }
    function onClick(e) {
      var t = e.target.closest && e.target.closest("[data-nav],[data-prev],[data-next],[data-mark],[data-markq],[data-goto],[data-size],[data-pic-again],.ex-pic-open"); if (!t || !root.contains(t)) return;
      var d = t.dataset;
      if (d.nav) { e.preventDefault(); show(ids.indexOf(d.nav)); }
      else if ("prev" in d) show(at - 1); else if ("next" in d) show(at + 1);
      else if ("mark" in d) toggle(ids[at]); else if (d.markq) toggle(d.markq);
      else if (d.goto) show(Number(d.goto)); else if (d.size) size(root, Number(d.size));
      else if ("picAgain" in d) again(); else zoom(t.querySelector("img"));
    }
    // N next, P previous, R mark for review, A to L choose an option. Never while typing, and never with Ctrl, Alt or Cmd.
    function onKey(e) {
      if (!single || e.ctrlKey || e.altKey || e.metaKey || e.repeat || document.querySelector(".mdl,.px-warn")) return;
      var f = e.target; if (f && (f.tagName === "TEXTAREA" || f.tagName === "SELECT" || (f.tagName === "INPUT" && !/^(radio|checkbox)$/.test(f.type)))) return;
      var k = String(e.key || "").toUpperCase(); if (k.length !== 1) return;
      if (k === "N") { if (at < end) show(at + 1); } else if (k === "P") { if (at) show(at - 1); } else if (k === "R") toggle(ids[at]);
      else { var n = LETTERS.indexOf(k), box = n >= 0 && pages[at] && pages[at].querySelectorAll(".ex-opt input")[n]; if (!box || box.disabled) return; box.click(); box.focus(); }
      e.preventDefault();
    }
    function zoom(img) {
      if (!img || !img.src) return;
      var m = document.createElement("div"), from = document.activeElement; m.className = "mdl ex-zoom"; m.innerHTML = '<div class="mbox" role="dialog" aria-modal="true" aria-label="Picture"><button type="button" class="btn" data-x>Close picture</button><div class="ex-zoom-in"><img src="' + esc(img.src) + '" alt="' + esc(img.alt) + '"></div></div>';
      var close = function () { m.remove(); document.removeEventListener("keydown", k); if (from) from.focus({ preventScroll: true }); }, k = function (e) { if (e.key === "Escape") close(); };
      m.onclick = function (e) { if (e.target === m || e.target.closest("[data-x]")) close(); }; document.addEventListener("keydown", k); document.body.appendChild(m); m.querySelector("button").focus();
    }
    function bad(fig, on) { fig.querySelector(".ex-pic-bad").hidden = !on; fig.querySelector(".ex-pic-open").hidden = on; fig.querySelector("figcaption").hidden = on; }
    function again() { o.pictures().then(function (urls) { root.querySelectorAll("[data-pic]").forEach(function (f) { var u = urls && urls[f.dataset.pic]; if (u) { bad(f, false); f.querySelector("img").src = u; } }); }).catch(function () { /* the message stays, with its button */ }); }
    root.querySelectorAll("[data-pic]").forEach(function (f) { var img = f.querySelector("img"); img.addEventListener("error", function () { bad(f, true); }); if (!img.getAttribute("src") || (img.complete && !img.naturalWidth && img.currentSrc)) bad(f, true); });
    root.addEventListener("click", onClick); document.addEventListener("keydown", onKey);
    show(at, true); refresh();
    return { go: show, goUpload: function () { if (upload) show(pages.length - 1); }, refresh: refresh, counts: counts, here: function () { return at; },
      state: function () { return { review: marked.slice(), seen: seen.slice(), at: ids[at] || null }; },
      stop: function () { root.removeEventListener("click", onClick); document.removeEventListener("keydown", onKey); root.classList.remove("ex-single"); } };
  }

  // A short practice exam to try the screen: made up on this page, never saved or marked by staff.
  function sample() {
    var plan = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220"><rect width="360" height="220" fill="#fff"/><g fill="none" stroke="#242424" stroke-width="6"><path d="M30 30h300v160H30zM190 30v70M190 140v50"/></g><g stroke="#ae4c1d" stroke-width="4" fill="none"><path d="M190 140a40 40 0 0 0-40-40h40"/></g><g font-family="Arial" font-size="18" fill="#242424"><text x="80" y="80">Room 1</text><text x="235" y="80">Room 2</text></g></svg>');
    return { practice: true, attempt_id: "practice", server_now: new Date().toISOString(), deadline_at: new Date(Date.now() + 600000).toISOString(), candidate_name: "Practice", answers: {}, state: {},
      exam: { id: "practice", title: "Practice exam", layout: "single", instructions: "This is only for practice. Nothing here is saved or marked.\nUse Previous and Next to move, and Mark for review to come back to a question.", duration_minutes: 10 },
      key: { p1: 1, p2: [0, 2], p3: 0, p4: "4" },
      questions: [
        { id: "p1", kind: "single", prompt: "Which of these is used to measure an angle?", options: ["Ruler", "Protractor", "Pencil", "Eraser"], marks: 1, required: true },
        { id: "p2", kind: "multiple", prompt: "Which TWO of these are drawing tools?", options: ["Set square", "Spoon", "Compass", "Plate"], marks: 1 },
        { id: "p3", kind: "true_false", prompt: "The picture shows a plan with two rooms and one inside door.", options: ["True", "False"], marks: 1, image_url: plan, image_alt: "A simple floor plan with Room 1, Room 2 and a door between them" },
        { id: "p4", kind: "short", prompt: "How many sides does a square have? Type a number.", options: [], marks: 1 },
        { id: "p5", kind: "essay", prompt: "Write one or two sentences about yourself. This shows how a written answer works.", options: [], marks: 1 }] };
  }
  function practiceScore(p, answers) {
    var right = 0; Object.keys(p.key).forEach(function (id) { var a = answers[id], k = p.key[id]; if (JSON.stringify(Array.isArray(a) ? a.slice().sort() : typeof a === "string" ? a.trim() : a) === JSON.stringify(k)) right++; });
    return { right: right, of: Object.keys(p.key).length };
  }
  window.AHExamCbt = { mount: mount, order: order, optionsHtml: optionsHtml, pictureHtml: pictureHtml, key: KEY, sample: sample, practiceScore: practiceScore };
})();
