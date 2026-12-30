/* V20.20: the score limits and grades set by the administrator, shared by every page that shows a mark.
 *   AHGrading.load(sb)          reads the rules once a page load (the standard rules are used until then)
 *   AHGrading.of(id)            the rules a result was marked under; today's rules without an id
 *   AHGrading.band(total, r)    the grade for a total          AHGrading.key(bands)     "Distinction 70 and above · …"
 *   AHGrading.tone(name, bands) the pill colour of a grade     AHGrading.limits(r)      "Attendance 40 + CA 30 + Exams 30 = 100"
 * V20.35: the assessments are a list the administrator sets, and an intake can have its own.
 *   AHGrading.parts(r)          [{ key, label, max }] in order   AHGrading.intake(id)       the rules of one intake
 *   AHGrading.row(x, intakeRules) the rules of one result, or those of its intake before it has marks
 *   AHGrading.mark(x, key)      one mark of a result              AHGrading.args(r, val)     the marks as the database takes them
 * The database works out every saved grade (migrations 109 and 124); this file only displays and previews. */
(function () {
  'use strict';
  var STANDARD = { id: null, attendance: 40, ca: 30, exams: 30, older: {}, bands: [{ name: 'Distinction', min: 70, pass: true }, { name: 'Credit', min: 60, pass: true }, { name: 'Pass', min: 50, pass: true }, { name: 'Fail', min: 0, pass: false }] };
  var rules = STANDARD;
  function use(r) { if (r && r.bands && r.bands.length) rules = Object.assign({ older: {} }, r); return rules; }
  async function load(sb) { try { var r = await sb.rpc('grading_rules'); if (!r.error) use(r.data); } catch (e) { /* the last known rules stay */ } return rules; }
  function of(id) { return id == null || id === rules.id ? rules : (rules.older || {})[id] || rules; }
  function band(total, r) { var b = (r || rules).bands.filter(function (x) { return total >= x.min; })[0]; return b ? b.name : ''; }
  function tone(name, bands) {
    var sets = bands ? [bands] : [rules.bands].concat(Object.keys(rules.older || {}).map(function (k) { return rules.older[k].bands; }), [STANDARD.bands]);
    for (var i = 0; i < sets.length; i++) for (var n = 0; n < sets[i].length; n++) if (sets[i][n].name === name) {
      if (!sets[i][n].pass) return 'bad'; if (n === 0) return 'ok'; return sets[i][n + 1] && sets[i][n + 1].pass ? 'info' : 'wait';
    }
    return name === 'Absent' ? 'none' : 'info';
  }
  function key(bands) { return (bands || rules.bands).map(function (b, i, all) { return b.name + ' ' + (i === 0 ? b.min + ' and above' : b.min === 0 ? 'below ' + all[i - 1].min : all[i - 1].min - 1 === b.min ? b.min : b.min + ' to ' + (all[i - 1].min - 1)); }).join(' · '); }
  // The letter beside a grade: the one the administrator set, otherwise A, B, C ... and F for the lowest fail (as in the database).
  function letter(name, bands) {
    bands = bands || rules.bands; var i = bands.map(function (b) { return b.name; }).indexOf(name); if (i < 0) return '';
    return bands[i].letter || (!bands[i].pass && i === bands.length - 1 ? 'F' : String.fromCharCode(65 + Math.min(i, 25)));
  }
  function parts(r) { r = r || rules; return r.parts || [{ key: 'attendance', label: 'Attendance', max: r.attendance }, { key: 'ca', label: 'CA', max: r.ca }, { key: 'exams', label: 'Exams', max: r.exams }]; }
  function limits(r) { return parts(r).map(function (p) { return p.label + ' ' + p.max; }).join(' + ') + ' = 100'; }
  // "Attendance 40, CA 30 and Exams 30", for sentences.
  function list(r, say) { var all = parts(r).map(say || function (p) { return p.label + ' ' + p.max; }); return all.length > 1 ? all.slice(0, -1).join(', ') + ' and ' + all[all.length - 1] : all[0]; }
  function intake(id) { return of((rules.intakes || {})[id]); }
  function row(x, now) { return of(x && x.grading_model === 'attendance_ca_exams_40_30_30' && x.scheme_id != null ? x.scheme_id : now); }
  var CORE = { attendance: 1, ca: 1, exams: 1 };
  function mark(x, key) { return !x ? null : CORE[key] ? x[key] : (x.extra || {})[key]; }
  function args(r, val) { var o = { p_attendance: null, p_ca: null, p_exams: null, p_extra: {} }; parts(r).forEach(function (p) { if (CORE[p.key]) o['p_' + p.key] = val(p.key); else o.p_extra[p.key] = val(p.key); }); return o; }
  // Every set of rules in use now: the standard one, then those of single intakes.
  function inUse() { var seen = {}; return [rules].concat(Object.keys(rules.intakes || {}).map(intake)).filter(function (r) { return seen[r.id] ? false : (seen[r.id] = 1); }); }
  window.AHGrading = { load: load, use: use, of: of, band: band, tone: tone, key: key, letter: letter, limits: limits, parts: parts, list: list, intake: intake, row: row, mark: mark, args: args, inUse: inUse, STANDARD: STANDARD };
})();
