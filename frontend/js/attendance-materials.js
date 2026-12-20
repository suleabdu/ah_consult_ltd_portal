/* V20.1 — attendance register and course materials library.
 * window.AHLearning mounts five screens into a container:
 *   tutorAttendance, tutorMaterials, studentAttendance, studentMaterials, report (staff).
 * All data goes through the database functions in migration 092; files use the private
 * 'materials' bucket and open with short-lived signed links. No inline handlers (CSP). */
(function () {
  'use strict';
  const MARKS = [['present', 'Present', 'P'], ['late', 'Late', 'L'], ['absent', 'Absent', 'A'], ['excused', 'Excused', 'E']];
  const MAX_FILE = 10 * 1024 * 1024;
  const EXT = /\.(pdf|docx?|pptx?|xlsx?|csv|txt|zip|png|jpe?g|dwg|dxf|skp|rvt|ifc|mp4)$/i;

  function css() {
    if (document.getElementById('alm-css')) return;
    const s = document.createElement('style'); s.id = 'alm-css';
    s.textContent = [
      '.alm-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 14px}',
      '.alm-tabs button{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid #d6dbe3;background:#fff;color:#1f2937;font:inherit;font-weight:600;cursor:pointer}',
      '.alm-tabs button[aria-selected="true"]{background:#0f3d5e;border-color:#0f3d5e;color:#fff}',
      '.alm-list{display:grid;gap:10px}',
      '.alm-card{border:1px solid #e3e7ee;border-radius:12px;padding:12px 14px;background:#fff;display:grid;gap:8px;min-width:0}',
      '.alm-card h4{margin:0;font-size:1rem;line-height:1.3;overflow-wrap:anywhere}',
      '.alm-meta{margin:0;color:#5b6472;font-size:.88rem;overflow-wrap:anywhere}',
      '.alm-head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}',
      '.alm-head>div{min-width:0;flex:1 1 200px}',
      '.alm-head>.alm-pct,.alm-head>.alm-actions{flex:0 0 auto;text-align:right}',
      '.alm-actions{display:flex;gap:6px;flex-wrap:wrap}',
      '.alm-seg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}',
      '.alm-seg button{min-height:44px;border-radius:10px;border:1px solid #d6dbe3;background:#f7f8fa;color:#1f2937;font:inherit;font-size:.86rem;font-weight:600;cursor:pointer;padding:0 4px}',
      '.alm-seg button[aria-pressed="true"][data-v="present"]{background:#1f7a4d;border-color:#1f7a4d;color:#fff}',
      '.alm-seg button[aria-pressed="true"][data-v="late"]{background:#b7791f;border-color:#b7791f;color:#fff}',
      '.alm-seg button[aria-pressed="true"][data-v="absent"]{background:#b42318;border-color:#b42318;color:#fff}',
      '.alm-seg button[aria-pressed="true"][data-v="excused"]{background:#475467;border-color:#475467;color:#fff}',
      '.alm-note{width:100%;box-sizing:border-box}',
      '.alm-bar{height:8px;border-radius:99px;background:#e9edf2;overflow:hidden}',
      '.alm-bar i{display:block;height:100%;border-radius:99px;background:#1f7a4d}',
      '.alm-bar i.mid{background:#b7791f}.alm-bar i.low{background:#b42318}',
      '.alm-pct{font-size:1.5rem;font-weight:700;line-height:1}',
      '.alm-save{position:sticky;bottom:0;z-index:5;margin-top:12px;padding:10px 12px;border:1px solid #e3e7ee;border-radius:12px;background:#fff;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;box-shadow:0 -4px 14px rgba(15,23,42,.08)}',
      '.alm-save span{font-weight:600}',
      '.alm-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:12px}',
      '.alm-form{display:grid;gap:8px}',
      '.alm-form .alm-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}',
      '.alm-recent{margin:0;padding:0;list-style:none;display:grid;gap:4px}',
      '.alm-recent li{display:flex;justify-content:space-between;gap:8px;font-size:.88rem;flex-wrap:wrap}',
      '.alm-group{margin:16px 0 8px;font-size:.95rem}',
      '.alm-chip{display:inline-block;padding:2px 8px;border-radius:99px;font-size:.78rem;font-weight:700;background:#eef2f6;color:#344054}',
      '.alm-chip.present{background:#e3f4ea;color:#1f7a4d}.alm-chip.late{background:#fdf1dc;color:#8a5a12}.alm-chip.absent{background:#fde7e5;color:#b42318}.alm-chip.excused{background:#eef2f6;color:#475467}',
      '@media (max-width:420px){.alm-seg button{font-size:.8rem}.alm-pct{font-size:1.3rem}.alm-save .btn{flex:1 1 100%}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  const fallbackEsc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fallbackDay = v => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const kit = o => ({ esc: o.esc || fallbackEsc, day: o.day || fallbackDay, toast: o.toast || ((m) => console.log(m)) });
  const size = n => n == null ? '' : n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const markLabel = v => (MARKS.find(m => m[0] === v) || [null, 'Not marked'])[1];
  const pctClass = p => p == null ? '' : p >= 75 ? '' : p >= 50 ? 'mid' : 'low';
  const today = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
  const errText = e => (e && (e.message || e.error_description)) || 'Something went wrong. Please try again.';

  async function openFile(sb, toast, path, name) {
    const r = await sb.storage.from('materials').createSignedUrl(path, 600, name ? { download: name } : undefined);
    if (r.error || !r.data) return toast('Could not open that file. You may not have access to it.', 1);
    window.open(r.data.signedUrl, '_blank', 'noopener');
  }

  function csvDownload(name, rows) {
    const cell = v => { const s = String(v == null ? '' : v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
    const text = rows.map(r => r.map(v => '"' + cell(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- staff course summary (tutor tab and admin page) ----------
  function report(o) {
    css(); const { esc, toast } = kit(o), root = o.root, courses = o.courses || [], intakes = o.intakes || [];
    if (!courses.length) { root.innerHTML = '<div class="notice i">No courses to report on yet.</div>'; return; }
    const cname = c => { const x = courses.find(k => k.code === c); return x ? x.name + (x.category ? ' (' + x.category + ')' : '') : c; };
    root.innerHTML = '<div class="alm-filters"><select class="in" data-r-course aria-label="Course">' +
      courses.map(c => '<option value="' + esc(c.code) + '">' + esc(cname(c.code)) + '</option>').join('') + '</select>' +
      '<select class="in" data-r-intake aria-label="Intake"><option value="">All intakes</option>' +
      intakes.map(i => '<option value="' + esc(i.id) + '">' + esc(i.label) + '</option>').join('') + '</select>' +
      '<button type="button" class="btn s g" data-r-export disabled>Export to Excel (CSV)</button></div><div data-r-out aria-live="polite"><p class="sub">Loading…</p></div>';
    const out = root.querySelector('[data-r-out]'), ex = root.querySelector('[data-r-export]'); let last = null;
    async function run() {
      const course = root.querySelector('[data-r-course]').value, intake = root.querySelector('[data-r-intake]').value || null;
      out.innerHTML = '<p class="sub">Loading…</p>'; ex.disabled = true;
      const r = await o.sb.rpc('attendance_report', { p_course: course, p_intake: intake });
      if (r.error) { out.innerHTML = '<div class="notice e">' + esc(errText(r.error)) + '</div>'; return; }
      const d = r.data || {}, list = d.students || []; last = { course, d };
      if (!list.length) { out.innerHTML = '<div class="notice i">No admitted students on this course' + (intake ? ' for this intake' : '') + ' yet.</div>'; return; }
      const marked = list.filter(s => s.percent != null), avg = marked.length ? Math.round(marked.reduce((a, s) => a + Number(s.percent), 0) / marked.length) : null;
      const low = marked.filter(s => Number(s.percent) < 75).length;
      out.innerHTML = '<p class="sub">' + list.length + ' student' + (list.length === 1 ? '' : 's') + ' · ' + (d.lectures || 0) + ' lecture' + (d.lectures === 1 ? '' : 's') + ' held · average ' + (avg == null ? 'not marked yet' : avg + '%') + (low ? ' · <b>' + low + ' below 75%</b>' : '') + '</p><div class="alm-list">' +
        list.map(s => '<div class="alm-card"><div class="alm-head"><div><h4>' + esc(s.name) + '</h4><p class="alm-meta">' + esc(s.student_id || 'No student ID') + ' · ' + esc(s.intake_label || '') + '</p></div><div class="alm-pct">' + (s.percent == null ? '<span class="alm-meta">Not marked</span>' : esc(s.percent) + '%') + '</div></div>' +
          (s.percent == null ? '' : '<div class="alm-bar" role="img" aria-label="Attendance ' + esc(s.percent) + ' percent"><i class="' + pctClass(Number(s.percent)) + '" style="width:' + Math.max(0, Math.min(100, Number(s.percent))) + '%"></i></div>') +
          '<p class="alm-meta">Present ' + s.present + ' · Late ' + s.late + ' · Absent ' + s.absent + ' · Excused ' + s.excused + '</p></div>').join('') + '</div>';
      ex.disabled = false;
    }
    ex.addEventListener('click', () => {
      if (!last) return;
      const rows = [['Student ID', 'Name', 'Intake', 'Present', 'Late', 'Absent', 'Excused', 'Attendance %']].concat((last.d.students || []).map(s => [s.student_id, s.name, s.intake_label, s.present, s.late, s.absent, s.excused, s.percent == null ? '' : s.percent]));
      csvDownload('attendance-' + last.course + '-' + new Date().toISOString().slice(0, 10) + '.csv', rows); toast('Attendance exported.');
    });
    root.querySelector('[data-r-course]').addEventListener('change', run);
    root.querySelector('[data-r-intake]').addEventListener('change', run);
    run();
  }

  // ---------- tutor: take a register ----------
  function tutorAttendance(o) {
    css(); const { esc, day, toast } = kit(o), root = o.root, courses = o.courses || [];
    const cname = c => { const x = courses.find(k => k.code === c); return x ? x.name : c; };
    let tab = 'take';
    function shell() {
      root.innerHTML = '<h1>Attendance</h1><p class="sub">Take the register for a lecture, then check each student\'s attendance for the course.</p>' +
        '<div class="alm-tabs" role="tablist"><button type="button" role="tab" data-tab="take" aria-selected="' + (tab === 'take') + '">Take a register</button><button type="button" role="tab" data-tab="sum" aria-selected="' + (tab === 'sum') + '">Course summary</button></div><div data-body></div>';
      root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; shell(); }));
      const body = root.querySelector('[data-body]');
      if (tab === 'sum') return report({ root: body, sb: o.sb, toast, esc, courses, intakes: o.intakes });
      const lectures = (o.lectures || []).filter(l => Date.parse(l.held_at) <= today()).sort((a, b) => Date.parse(b.held_at) - Date.parse(a.held_at));
      if (!lectures.length) { body.innerHTML = '<div class="notice i">No lectures have taken place yet. Add lectures in <b>Lectures</b>; their registers open here from the lecture date.</div>'; return; }
      body.innerHTML = '<div class="alm-list">' + lectures.map(l => '<div class="alm-card"><div class="alm-head"><div><h4>' + esc(l.title) + '</h4><p class="alm-meta">' + esc(cname(l.course_code)) + ' · ' + esc(day(l.held_at)) + '</p></div><div class="alm-actions"><button type="button" class="btn s" data-reg="' + esc(l.id) + '">Take register</button></div></div></div>').join('') + '</div>';
      body.querySelectorAll('[data-reg]').forEach(b => b.addEventListener('click', () => register(b.dataset.reg)));
    }
    async function register(id) {
      root.innerHTML = '<p class="sub">Loading the register…</p>';
      const r = await o.sb.rpc('lecture_register', { p_lecture: id });
      if (r.error) { toast(errText(r.error), 1); return shell(); }
      const lec = r.data.lecture || {}, students = r.data.students || [];
      const state = new Map(students.map(s => [s.application_id, { status: s.status || '', note: s.note || '' }]));
      const changed = new Set();
      root.innerHTML = '<p><button type="button" class="btn s g" data-back>← All registers</button></p><h1>' + esc(lec.title) + '</h1><p class="sub">' + esc(lec.course_name || lec.course_code) + ' · ' + esc(day(lec.held_at)) + (lec.intake_label ? ' · ' + esc(lec.intake_label) : '') + '</p>' +
        (students.length ? '<div class="alm-actions" style="margin-bottom:10px"><button type="button" class="btn s g" data-all="present">Mark everyone not yet marked as present</button></div><div class="alm-list">' +
          students.map(s => '<div class="alm-card" data-st="' + esc(s.application_id) + '"><div class="alm-head"><div><h4>' + esc(s.name) + '</h4><p class="alm-meta">' + esc(s.student_id || 'No student ID') + '</p></div></div>' +
            '<div class="alm-seg" role="group" aria-label="Attendance for ' + esc(s.name) + '">' + MARKS.map(m => '<button type="button" data-v="' + m[0] + '" aria-pressed="' + (s.status === m[0]) + '">' + m[1] + '</button>').join('') + '</div>' +
            '<input class="in alm-note" data-note maxlength="300" placeholder="Note (optional), e.g. reason for absence" value="' + esc(s.note || '') + '"' + (s.status && s.status !== 'present' ? '' : ' hidden') + '></div>').join('') +
          '</div><div class="alm-save"><span data-count></span><button type="button" class="btn" data-save>Save register</button></div>'
          : '<div class="notice i">No admitted students are enrolled for this lecture yet.</div>');
      root.querySelector('[data-back]').addEventListener('click', shell);
      if (!students.length) return;
      const count = () => { const n = [...state.values()].filter(v => v.status).length; root.querySelector('[data-count]').textContent = n + ' of ' + students.length + ' marked' + (changed.size ? ' · ' + changed.size + ' unsaved' : ''); };
      const paint = card => { const v = state.get(card.dataset.st); card.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v.status))); card.querySelector('[data-note]').hidden = !(v.status && v.status !== 'present'); };
      root.querySelectorAll('[data-st]').forEach(card => {
        card.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { state.get(card.dataset.st).status = b.dataset.v; changed.add(card.dataset.st); paint(card); count(); }));
        card.querySelector('[data-note]').addEventListener('input', e => { state.get(card.dataset.st).note = e.target.value; changed.add(card.dataset.st); count(); });
      });
      root.querySelector('[data-all]').addEventListener('click', () => { root.querySelectorAll('[data-st]').forEach(card => { const v = state.get(card.dataset.st); if (!v.status) { v.status = 'present'; changed.add(card.dataset.st); paint(card); } }); count(); });
      root.querySelector('[data-save]').addEventListener('click', async e => {
        if (!changed.size) return toast('Nothing has changed.');
        const marks = [...changed].map(a => ({ application_id: a, status: state.get(a).status, note: state.get(a).note })).filter(m => m.status);
        e.target.disabled = true; e.target.textContent = 'Saving…';
        const s = await o.sb.rpc('save_lecture_attendance', { p_lecture: id, p_marks: marks });
        e.target.disabled = false; e.target.textContent = 'Save register';
        if (s.error) return toast(errText(s.error), 1);
        changed.clear(); count(); toast('Register saved for ' + s.data + ' student' + (s.data === 1 ? '' : 's') + '.');
      });
      count();
    }
    shell();
  }

  // ---------- tutor / academic staff: materials library ----------
  function tutorMaterials(o) {
    css(); const { esc, day, toast } = kit(o), root = o.root, courses = o.courses || [], intakes = o.intakes || [];
    const cname = c => { const x = courses.find(k => k.code === c); return x ? x.name : c; };
    const ilabel = i => (intakes.find(x => x.id === i) || {}).label || 'All intakes';
    async function render() {
      root.innerHTML = (o.bare ? '' : '<h1>Course materials</h1><p class="sub">Share notes, slides and files with your students. Only students admitted to the course (and intake, if you choose one) can open them.</p>') +
        (courses.length ? '<div class="panel"><h3>Add a material</h3><div class="alm-form"><input class="in" data-m-title maxlength="160" placeholder="Title, e.g. Week 2 slides"><div class="alm-two"><select class="in" data-m-course aria-label="Course">' + courses.map(c => '<option value="' + esc(c.code) + '">' + esc(cname(c.code)) + '</option>').join('') + '</select><select class="in" data-m-intake aria-label="Intake"><option value="">All intakes</option>' + intakes.map(i => '<option value="' + esc(i.id) + '">' + esc(i.label) + '</option>').join('') + '</select></div>' +
          '<textarea class="in" data-m-desc rows="2" maxlength="1000" placeholder="What it covers (optional)"></textarea><label class="f" for="almFile">File (up to 10 MB: PDF, Word, PowerPoint, Excel, images, CAD, ZIP)</label><input type="file" id="almFile" class="in" data-m-file><div class="row"><button type="button" class="btn" data-m-add>Publish material</button></div></div></div>'
          : '<div class="notice i">You are not assigned to a course yet, so you cannot publish materials.</div>') +
        '<div data-m-list aria-live="polite"><p class="sub">Loading materials…</p></div>';
      const add = root.querySelector('[data-m-add]');
      if (add) add.addEventListener('click', publish);
      await list();
    }
    async function list() {
      const box = root.querySelector('[data-m-list]');
      if (!courses.length) { box.innerHTML = ''; return; }
      const r = await o.sb.from('course_materials').select('*').in('course_code', courses.map(c => c.code)).order('created_at', { ascending: false });
      if (r.error) { box.innerHTML = '<div class="notice e">' + esc(errText(r.error)) + '</div>'; return; }
      const rows = r.data || [];
      if (!rows.length) { box.innerHTML = '<div class="notice i">No materials published yet.</div>'; return; }
      box.innerHTML = '<div class="alm-list">' + rows.map(m => '<div class="alm-card"><div class="alm-head"><div><h4>' + esc(m.title) + '</h4><p class="alm-meta">' + esc(cname(m.course_code)) + ' · ' + esc(ilabel(m.intake_id)) + ' · ' + esc(day(m.created_at)) + (m.uploaded_by_name ? ' · ' + esc(m.uploaded_by_name) : '') + '</p>' + (m.description ? '<p class="alm-meta">' + esc(m.description) + '</p>' : '') + '<p class="alm-meta">' + esc(m.file_name) + (m.file_size ? ' · ' + size(m.file_size) : '') + '</p></div>' +
        '<div class="alm-actions"><button type="button" class="btn s g" data-m-open="' + esc(m.file_path) + '" data-m-name="' + esc(m.file_name) + '">Open</button>' + (m.uploaded_by === o.userId || o.canRemoveAll ? '<button type="button" class="btn s r" data-m-del="' + esc(m.id) + '">Remove</button>' : '') + '</div></div></div>').join('') + '</div>';
      box.querySelectorAll('[data-m-open]').forEach(b => b.addEventListener('click', () => openFile(o.sb, toast, b.dataset.mOpen, b.dataset.mName)));
      box.querySelectorAll('[data-m-del]').forEach(b => b.addEventListener('click', async () => {
        if (!confirm('Remove this material? Students will no longer see it.')) return;
        b.disabled = true; const d = await o.sb.rpc('remove_course_material', { p_id: b.dataset.mDel });
        if (d.error) { b.disabled = false; return toast(errText(d.error), 1); }
        if (d.data) await o.sb.storage.from('materials').remove([d.data]).catch(() => null);
        toast('Material removed.'); list();
      }));
    }
    async function publish(e) {
      const title = root.querySelector('[data-m-title]').value.trim(), f = root.querySelector('[data-m-file]').files[0];
      if (title.length < 2) return toast('Enter a title for the material.', 1);
      if (!f) return toast('Choose a file to upload.', 1);
      if (f.size > MAX_FILE) return toast('That file is over 10 MB. Compress it or split it into parts.', 1);
      if (!EXT.test(f.name)) return toast('That file type is not accepted. Use PDF, Word, PowerPoint, Excel, an image, CAD or ZIP.', 1);
      const btn = e.target; btn.disabled = true; btn.textContent = 'Uploading…';
      const path = o.userId + '/library/' + Date.now() + '-' + f.name.replace(/[^\w.-]/g, '_').slice(-120);
      const u = await o.sb.storage.from('materials').upload(path, f, { upsert: false, contentType: f.type || undefined });
      if (u.error) { btn.disabled = false; btn.textContent = 'Publish material'; return toast('Upload failed: ' + errText(u.error), 1); }
      const r = await o.sb.rpc('add_course_material', { p_course: root.querySelector('[data-m-course]').value, p_intake: root.querySelector('[data-m-intake]').value || null, p_title: title, p_description: root.querySelector('[data-m-desc]').value.trim() || null, p_file_path: path, p_file_name: f.name, p_file_size: f.size, p_mime: f.type || null });
      btn.disabled = false; btn.textContent = 'Publish material';
      if (r.error) { await o.sb.storage.from('materials').remove([path]).catch(() => null); return toast(errText(r.error), 1); }
      toast('Material published. Students on the course can open it now.'); render();
    }
    render();
  }

  // ---------- student ----------
  let cache = null;
  async function learning(sb, fresh) {
    if (!fresh && cache && Date.now() - cache.at < 60000) return cache.data;
    const r = await sb.rpc('my_learning'); if (r.error) throw r.error;
    cache = { at: Date.now(), data: r.data || {} }; return cache.data;
  }

  async function studentAttendance(o) {
    css(); const { esc, day } = kit(o), root = o.root;
    root.innerHTML = '<h1>Attendance</h1><p class="sub">Your attendance for each course, from the registers your tutors take. Late counts as attended; excused lectures are not counted against you.</p><div data-a-out aria-live="polite"><p class="sub">Loading…</p></div>';
    const out = root.querySelector('[data-a-out]');
    let d; try { d = await learning(o.sb, o.fresh); } catch (e) { out.innerHTML = '<div class="notice e">' + esc(errText(e)) + '</div>'; return; }
    const list = d.attendance || [];
    if (!list.length) { out.innerHTML = '<div class="notice i">Attendance appears here once you are admitted to a course.</div>'; return; }
    out.innerHTML = '<div class="alm-list">' + list.map(c => {
      const p = c.percent == null ? null : Number(c.percent), recent = c.recent || [];
      return '<div class="alm-card"><div class="alm-head"><div><h4>' + esc(c.course_name) + '</h4><p class="alm-meta">' + esc(c.course_category || '') + ' · ' + c.lectures_held + ' lecture' + (c.lectures_held === 1 ? '' : 's') + ' held</p></div><div class="alm-pct">' + (p == null ? '<span class="alm-meta">Not marked yet</span>' : p + '%') + '</div></div>' +
        (p == null ? '' : '<div class="alm-bar" role="img" aria-label="Attendance ' + p + ' percent"><i class="' + pctClass(p) + '" style="width:' + Math.max(0, Math.min(100, p)) + '%"></i></div>') +
        '<p class="alm-meta">Present ' + c.present + ' · Late ' + c.late + ' · Absent ' + c.absent + ' · Excused ' + c.excused + '</p>' +
        (recent.length ? '<details><summary>Recent lectures</summary><ul class="alm-recent">' + recent.map(x => '<li><span>' + esc(x.title) + ' · ' + esc(day(x.held_at)) + '</span><span class="alm-chip ' + esc(x.status) + '">' + esc(markLabel(x.status)) + '</span></li>').join('') + '</ul></details>' : '') + '</div>';
    }).join('') + '</div><p class="sub" style="margin-top:12px">If a mark looks wrong, message your tutor from <b>My tutors</b>.</p>';
  }

  async function studentMaterials(o) {
    css(); const { esc, day, toast } = kit(o), root = o.root;
    root.innerHTML = '<h1>Course materials</h1><p class="sub">Notes, slides and files your tutors share for your courses. Links open for 10 minutes; open them again from here at any time.</p><div data-s-out aria-live="polite"><p class="sub">Loading…</p></div>';
    const out = root.querySelector('[data-s-out]');
    let d; try { d = await learning(o.sb, o.fresh); } catch (e) { out.innerHTML = '<div class="notice e">' + esc(errText(e)) + '</div>'; return; }
    const list = d.materials || [];
    if (!list.length) { out.innerHTML = '<div class="notice i">No materials have been shared for your courses yet.</div>'; return; }
    const groups = []; list.forEach(m => { let g = groups.find(x => x.code === m.course_code); if (!g) groups.push(g = { code: m.course_code, name: m.course_name, items: [] }); g.items.push(m); });
    out.innerHTML = groups.map(g => '<h3 class="alm-group">' + esc(g.name) + ' <span class="alm-meta">(' + g.items.length + ')</span></h3><div class="alm-list">' + g.items.map(m => '<div class="alm-card"><div class="alm-head"><div><h4>' + esc(m.title) + '</h4>' + (m.description ? '<p class="alm-meta">' + esc(m.description) + '</p>' : '') + '<p class="alm-meta">' + esc(m.file_name) + (m.file_size ? ' · ' + size(m.file_size) : '') + ' · ' + esc(day(m.created_at)) + (m.uploaded_by_name ? ' · ' + esc(m.uploaded_by_name) : '') + '</p></div><div class="alm-actions"><button type="button" class="btn s" data-s-open="' + esc(m.file_path) + '" data-s-name="' + esc(m.file_name) + '">Download</button></div></div></div>').join('') + '</div>').join('');
    out.querySelectorAll('[data-s-open]').forEach(b => b.addEventListener('click', () => openFile(o.sb, toast, b.dataset.sOpen, b.dataset.sName)));
  }

  window.AHLearning = { tutorAttendance, tutorMaterials, studentAttendance, studentMaterials, report, _csv: csvDownload };
})();
