/* =============================================================================
   js/exam-bank.js  -  question bank and random question sets (V20.18)

   open(o)  the bank of one course: find, add, import, edit and delete questions, or
            (with o.exam) choose questions to copy into that exam.
   save(o)  copy an exam's questions into the bank; questions already there are kept once.
   draw(o)  the "Random questions" panel of an exam.
   An exam always gets its own copy, so a change in the bank never changes an exam.
   ============================================================================= */
(function () {
  "use strict";
  var LEVELS = { easy: "Easy", medium: "Medium", hard: "Hard" }, PICS = "exam-question-images";
  var norm = function (s) { return String(s || "").trim().toLowerCase(); }, uniq = function (a) { return a.filter(function (x, i) { return x && a.map(norm).indexOf(norm(x)) === i; }).sort(); };
  // Pictures are copied, so deleting one never empties the other.
  async function copyPic(sb, from, folder) {
    var to = folder + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + from.slice(from.lastIndexOf("."));
    var r = await sb.storage.from(PICS).copy(from, to); if (r.error) throw r.error; return to;
  }
  // The same rule as portal_exam_draw_map: a question belongs to the first line it fits; the rest go to everyone.
  function lineOf(rules, q) { for (var i = 0; i < rules.length; i++) { var r = rules[i]; if ((!r.topic || norm(r.topic) === norm(q.topic)) && (!r.difficulty || r.difficulty === q.difficulty)) return i; } return -1; }
  function plan(rules, qs) {
    var out = { lines: rules.map(function (r) { return { need: Number(r.count) || 0, marks: [], fit: 0 }; }), all: 0, count: 0, marks: 0, problem: "" };
    qs.forEach(function (q) { var i = lineOf(rules, q), m = Number(q.marks || 0); if (i < 0) { out.all++; out.count++; out.marks += m; } else { out.lines[i].fit++; if (out.lines[i].marks.indexOf(m) < 0) out.lines[i].marks.push(m); } });
    out.lines.forEach(function (l, i) {
      out.count += l.need; out.marks += l.need * (l.marks.length ? Math.max.apply(null, l.marks) : 0);
      l.problem = l.need < 1 ? "Enter how many" : l.need > l.fit ? "Only " + l.fit + " fit" : l.marks.length > 1 ? "Marks differ (" + l.marks.sort(function (a, b) { return a - b; }).join(", ") + ")" : "";
      if (l.problem && !out.problem) out.problem = "Line " + (i + 1) + ": " + (l.marks.length > 1 && l.need <= l.fit ? "every question must carry the same marks, so the exam is equal for all candidates." : l.problem.toLowerCase() + ".");
    });
    return out;
  }

  async function save(o) {
    var course = o.exam.course_code; if (!course) return o.toast("Choose the course of this exam in Details first.", 1);
    var seen = {}, rows = o.questions.map(function (q) { return { course_code: course, topic: q.topic || null, difficulty: q.difficulty || null, kind: q.kind, prompt: q.prompt, options: q.options || [], correct: q.correct, marks: q.marks, keep_order: !!q.keep_order }; })
      .filter(function (r) { var k = r.kind + "\n" + norm(r.prompt) + "\n" + JSON.stringify(r.options); if (seen[k]) return false; seen[k] = 1; return true; });
    var r = await o.sb.from("portal_question_bank").upsert(rows, { onConflict: "course_code,fingerprint", ignoreDuplicates: true }).select("id,kind,prompt,options"); if (r.error) return o.toast(r.error.message, 1);
    var missed = 0, added = r.data || [];
    await Promise.all(added.map(async function (b) {
      var q = o.questions.filter(function (x) { return x.image_path && x.kind === b.kind && norm(x.prompt) === norm(b.prompt) && JSON.stringify(x.options || []) === JSON.stringify(b.options); })[0]; if (!q) return;
      try { var p = await copyPic(o.sb, q.image_path, "bank/" + course), u = await o.sb.from("portal_question_bank").update({ image_path: p, image_alt: q.image_alt }).eq("id", b.id); if (u.error) throw u.error; } catch (_) { missed++; }
    }));
    var old = o.questions.length - added.length;
    o.toast((added.length ? added.length + " question" + (added.length > 1 ? "s" : "") + " saved to the question bank." : "Nothing new to save.") + (old ? " " + old + (old > 1 ? " were" : " was") + " already there." : "") + (missed ? " " + missed + " picture(s) could not be copied." : ""), missed ? 1 : 0);
  }

  function open(o) {
    var esc = o.esc, sb = o.sb, toast = o.toast, pickMode = !!o.exam, course = o.exam ? o.exam.course_code : o.course || (o.courses[0] || {}).code, L = null, chosen = {}, f = { topic: "", level: "", text: "" }, back = document.activeElement, editing = "";
    if (pickMode && !course) return toast("Choose the course of this exam in Details first.", 1);
    if (!course) return toast("No course is assigned to you yet.", 1);
    var m = document.createElement("div"); m.className = "mdl";
    m.innerHTML = '<div class="mbox qb-box" role="dialog" aria-modal="true" aria-labelledby="qbT"><div class="qb-head"><h3 id="qbT" tabindex="-1">' + (pickMode ? "Add from the question bank" : "Question bank") + '</h3><button class="btn g s" type="button" data-x>Close</button></div><div data-body><p class="sub" role="status">Loading questions…</p></div></div>';
    document.body.appendChild(m); m.querySelector("#qbT").focus();
    var body = m.querySelector("[data-body]"), close = function () { document.removeEventListener("keydown", key); m.remove(); if (back && back.isConnected) back.focus(); };
    var key = function (e) { if (e.key === "Escape" && !editing && m === [].slice.call(document.querySelectorAll(".mdl")).pop()) close(); }; document.addEventListener("keydown", key); m.querySelector("[data-x]").onclick = close;
    async function load() {
      var r = await sb.from("portal_question_bank").select("*").eq("course_code", course).order("topic", { nullsFirst: false }).order("created_at").limit(2000);
      if (!m.isConnected) return; if (r.error) { body.innerHTML = '<div class="notice e" role="alert">The question bank could not be loaded. <button class="btn s" type="button" data-again>Try again</button></div>'; body.querySelector("[data-again]").onclick = load; return; }
      L = r.data || []; draw();
    }
    var has = function (q) { return pickMode && o.questions.some(function (x) { return x.bank_id === q.id || (x.kind === q.kind && norm(x.prompt) === norm(q.prompt)); }); };
    var shown = function () { return L.filter(function (q) { return (!f.topic || norm(q.topic) === norm(f.topic) || (f.topic === "-" && !q.topic)) && (!f.level || q.difficulty === f.level || (f.level === "-" && !q.difficulty)) && (!f.text || norm(q.prompt + " " + (q.options || []).join(" ")).indexOf(f.text) >= 0); }); };
    function card(q) {
      var used = has(q), ans = q.kind === "essay" || !q.correct ? "Marked by hand" : q.kind === "short" ? "Accepts: " + q.correct.join(" / ") : "Answer: " + q.correct.map(function (c) { return q.options[c]; }).join(" · ");
      return '<li class="qb-q" data-b="' + q.id + '">' + (pickMode ? '<input type="checkbox" data-pick aria-label="Choose: ' + esc(q.prompt.slice(0, 80)) + '"' + (chosen[q.id] ? " checked" : "") + (used ? " disabled" : "") + ">" : "") + '<div class="qb-main"><div class="qb-tags"><small class="pill info">' + esc(o.kinds[q.kind]) + '</small><small class="pill none">' + Number(q.marks) + ' marks</small>' + (q.topic ? '<small class="pill none">' + esc(q.topic) + "</small>" : "") + (q.difficulty ? '<small class="pill none">' + LEVELS[q.difficulty] + "</small>" : "") + (used ? '<small class="pill ok">In this exam</small>' : "") + "</div><p>" + esc(q.prompt) + "</p>" + (o.picHtml ? o.picHtml(q) : "") + '<p class="sub">' + esc(ans) + "</p></div>" +
        (pickMode ? "" : '<div class="qb-acts"><button class="btn g s" type="button" data-edit>Edit</button><button class="btn r s" type="button" data-del>Delete</button></div>') + "</li>";
    }
    function draw() {
      var S = shown(), n = Object.keys(chosen).length, topics = uniq(L.map(function (q) { return q.topic; })), opt = function (v, l, on) { return '<option value="' + esc(v) + '"' + (on ? " selected" : "") + ">" + esc(l) + "</option>"; };
      body.innerHTML = '<div class="qb-bar">' + (pickMode ? "" : '<label class="f">Course<select class="in" data-course>' + o.courses.map(function (c) { return opt(c.code, c.name, c.code === course); }).join("") + "</select></label>") +
        '<label class="f">Topic<select class="in" data-topic>' + opt("", "All topics", !f.topic) + topics.map(function (t) { return opt(t, t, norm(t) === norm(f.topic)); }).join("") + opt("-", "No topic", f.topic === "-") + '</select></label><label class="f">Difficulty<select class="in" data-level>' + opt("", "All", !f.level) + Object.keys(LEVELS).map(function (k) { return opt(k, LEVELS[k], k === f.level); }).join("") + opt("-", "Not set", f.level === "-") + '</select></label><label class="f">Find<input class="in" type="search" data-text placeholder="Words in the question" value="' + esc(f.text) + '"></label></div>' +
        '<div class="row qb-tools">' + (pickMode ? '<button class="btn" type="button" data-add' + (n ? "" : " disabled") + ">Add " + (n || "") + " question" + (n === 1 ? "" : "s") + ' to this exam</button><button class="btn g s" type="button" data-allshown>Choose all shown</button>' : '<button class="btn" type="button" data-new>Add question</button><button class="btn g" type="button" data-import>Import from spreadsheet</button><input type="file" data-file accept=".csv,.xlsx" hidden>') + '<span class="sub" role="status">' + S.length + " of " + L.length + " question" + (L.length === 1 ? "" : "s") + "</span></div><div data-form></div>" +
        (S.length ? '<ul class="qb-list">' + S.map(card).join("") + "</ul>" : '<div class="notice i">' + (L.length ? "No question matches." : "No questions for this course yet. " + (pickMode ? "Open an exam that has questions and press <b>Save to question bank</b>." : "Add one, import a spreadsheet, or press <b>Save to question bank</b> in an exam.")) + "</div>");
      if (o.loadPics) o.loadPics(body); wire(S);
    }
    function wire(S) {
      var on = function (s, ev, fn) { var e = body.querySelector(s); if (e) e[ev] = function () { fn(e); }; }, one = function (b) { return L.filter(function (q) { return q.id === b.closest("[data-b]").dataset.b; })[0]; };
      on("[data-course]", "onchange", function (e) { course = e.value; f = { topic: "", level: "", text: "" }; load(); });
      on("[data-topic]", "onchange", function (e) { f.topic = e.value; draw(); body.querySelector("[data-topic]").focus(); }); on("[data-level]", "onchange", function (e) { f.level = e.value; draw(); body.querySelector("[data-level]").focus(); });
      on("[data-text]", "oninput", function (e) { clearTimeout(e.t); e.t = setTimeout(function () { f.text = norm(e.value); draw(); var x = body.querySelector("[data-text]"); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); });
      body.querySelectorAll("[data-pick]").forEach(function (c) { c.onchange = function () { var id = one(c).id; if (c.checked) chosen[id] = 1; else delete chosen[id]; var n = Object.keys(chosen).length, b = body.querySelector("[data-add]"); b.disabled = !n; b.textContent = "Add " + (n || "") + " question" + (n === 1 ? "" : "s") + " to this exam"; }; });
      on("[data-allshown]", "onclick", function () { S.forEach(function (q) { if (!has(q)) chosen[q.id] = 1; }); draw(); });
      on("[data-add]", "onclick", addToExam);
      var form = function (box, q) { editing = "1"; box.innerHTML = o.qForm(q, true, uniq(L.map(function (x) { return x.topic; }))); o.wireQForm(box.querySelector("form"), function (changed) { editing = ""; if (changed) load(); else draw(); }, { course: course, list: L }); box.querySelector("textarea").focus(); };
      on("[data-new]", "onclick", function () { form(body.querySelector("[data-form]")); });
      on("[data-import]", "onclick", function () { body.querySelector("[data-file]").click(); }); on("[data-file]", "onchange", function (e) { if (e.files[0]) o.importQuestions(e.files[0], { course: course, done: load }); e.value = ""; });
      body.querySelectorAll("[data-edit]").forEach(function (b) { b.onclick = function () { form(b.closest("[data-b]"), one(b)); }; });
      body.querySelectorAll("[data-del]").forEach(function (b) { b.onclick = async function () { var q = one(b); if (!window.confirm("Delete this question from the bank? Exams that already use it keep their copy.")) return; var r = await sb.from("portal_question_bank").delete().eq("id", q.id); if (r.error) return toast(r.error.message, 1); if (q.image_path) sb.storage.from(PICS).remove([q.image_path]).catch(function () { /* an unused picture is harmless */ }); toast("Question deleted from the bank."); load(); }; });
    }
    async function addToExam(b) {
      b.disabled = true; b.textContent = "Adding…"; var picks = L.filter(function (q) { return chosen[q.id]; }), pos = o.questions.reduce(function (n, q) { return Math.max(n, q.position || 0); }, 0), made = [];
      try {
        var rows = await Promise.all(picks.map(async function (q, i) { var p = q.image_path ? await copyPic(sb, q.image_path, o.exam.id) : null; if (p) made.push(p);
          return { exam_id: o.exam.id, bank_id: q.id, position: pos + i + 1, topic: q.topic, difficulty: q.difficulty, kind: q.kind, prompt: q.prompt, options: q.options, correct: q.correct, marks: q.marks, keep_order: q.keep_order, image_path: p, image_alt: p ? q.image_alt : null }; }));
        var r = await sb.from("portal_exam_questions").insert(rows); if (r.error) throw r.error;
      } catch (e) { if (made.length) sb.storage.from(PICS).remove(made).catch(function () { /* an unused picture is harmless */ }); draw(); return toast(e.message || "The questions could not be added.", 1); }
      close(); toast(picks.length + " question" + (picks.length > 1 ? "s" : "") + " added to this exam."); o.done();
    }
    load();
  }

  // ---------- random questions ----------
  function draw(o) {
    var esc = o.esc, box = o.box, rules = (o.exam.draw || []).map(function (r) { return { topic: r.topic || "", difficulty: r.difficulty || "", count: r.count }; }), isOpen = !!o.exam.draw;
    function html() {
      var P = plan(rules, o.questions), topics = uniq(o.questions.map(function (q) { return q.topic; }));
      var sel = function (name, list, v, any, label) { return '<label class="f"><span>' + label + '</span><select class="in" data-r="' + name + '"' + (o.lock ? " disabled" : "") + '><option value="">' + any + "</option>" + list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (norm(x[0]) === norm(v) ? " selected" : "") + ">" + esc(x[1]) + "</option>"; }).join("") + "</select></label>"; };
      box.innerHTML = '<details class="panel qd"' + (isOpen ? " open" : "") + '><summary><b>Random questions</b> <span class="sub">' + (o.exam.draw ? "On: each candidate gets " + plan(o.exam.draw, o.questions).count + " of " + o.questions.length + " questions" : "Off: every candidate gets every question") + '</span></summary><p class="sub">Choose how many questions to draw for each candidate. A question belongs to the first line it fits. Questions that fit no line go to everyone.</p>' +
        rules.map(function (r, i) { var l = P.lines[i]; return '<div class="qd-line" data-line="' + i + '" role="group" aria-label="Line ' + (i + 1) + '">' + '<label class="f"><span>Draw</span><input class="in" type="number" min="1" max="999" data-r="count" value="' + esc(r.count) + '"' + (o.lock ? " disabled" : "") + "></label>" + sel("topic", topics.map(function (t) { return [t, t]; }), r.topic, "Any topic", "Topic") + sel("difficulty", Object.keys(LEVELS).map(function (k) { return [k, LEVELS[k]]; }), r.difficulty, "Any difficulty", "Difficulty") + '<p class="qd-fit' + (l.problem ? " is-bad" : "") + '">' + (l.problem ? esc(l.problem) : "From " + l.fit) + "</p>" + (o.lock ? "" : '<button class="btn g s" type="button" data-rm aria-label="Remove line ' + (i + 1) + '">Remove</button>') + "</div>"; }).join("") +
        (rules.length ? '<p class="qd-sum" role="status">' + (P.problem ? "<b>Not ready.</b> " + esc(P.problem) : "Each candidate gets <b>" + P.count + " questions</b> and <b>" + Math.round(P.marks * 100) / 100 + " marks</b>" + (P.all ? " (" + P.all + " the same for everyone)" : "") + ".") + "</p>" : "") +
        (o.lock ? "" : '<div class="row"><button class="btn g s" type="button" data-more>Add a line</button><button class="btn s" type="button" data-save' + (P.problem || (!rules.length && !o.exam.draw) ? " disabled" : "") + ">" + (rules.length ? "Save random questions" : "Save: everyone gets every question") + "</button></div>") + "</details>";
      box.querySelector("details").ontoggle = function (e) { isOpen = e.target.open; };
      var again = function (sel) { html(); var x = box.querySelector(sel); if (x) x.focus(); };
      box.querySelectorAll("[data-line]").forEach(function (row) { var i = Number(row.dataset.line);
        row.querySelectorAll("[data-r]").forEach(function (e) { e.onchange = function () { rules[i][e.dataset.r] = e.dataset.r === "count" ? Math.max(0, Math.min(999, Math.floor(Number(e.value) || 0))) : e.value; again('[data-line="' + i + '"] [data-r="' + e.dataset.r + '"]'); }; });
        var rm = row.querySelector("[data-rm]"); if (rm) rm.onclick = function () { rules.splice(i, 1); again("[data-more]"); }; });
      var more = box.querySelector("[data-more]"); if (more) more.onclick = function () { rules.push({ topic: "", difficulty: "", count: 1 }); isOpen = true; again('[data-line="' + (rules.length - 1) + '"] [data-r="count"]'); };
      var sv = box.querySelector("[data-save]"); if (sv) sv.onclick = async function () { sv.disabled = true;
        var r = await o.sb.from("portal_exams").update({ draw: rules.length ? rules.map(function (x) { return { topic: x.topic || null, difficulty: x.difficulty || null, count: x.count }; }) : null }).eq("id", o.exam.id).select().single();
        if (r.error) { sv.disabled = false; return o.toast(r.error.message, 1); } o.toast(rules.length ? "Random questions saved." : "Every candidate now gets every question."); o.done(r.data); };
    }
    html();
  }
  window.AHExamBank = { open: open, save: save, draw: draw, plan: plan, levels: LEVELS };
})();
