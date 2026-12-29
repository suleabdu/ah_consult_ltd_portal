// Tidies what an office types or uploads about a student, so it is stored the same way every time.
// Each function gives the clean value and, where it cannot be sure, a problem (refused) or a check (a person must confirm).
export type Tidy = { value: string; problem?: string; check?: string };
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
export const oneLine = (x: unknown) => String(x ?? '').normalize('NFC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, '').replace(/\s+/gu, ' ').trim();
const month = (w: string) => { const t = w.toLowerCase().replace(/\.$/, ''); return t.length < 3 ? 0 : t === 'sept' ? 9 : MONTHS.findIndex((m) => m === t || (t.length === 3 && m.startsWith(t))) + 1; };
const pad = (n: number) => String(n).padStart(2, '0');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const longDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${cap(MONTHS[m - 1])} ${y}`; };

export function tidyEmail(x: unknown): Tidy {
  const value = oneLine(x).replace(/\s/g, '').replace(/^mailto:/i, '').replace(/[.,;]+$/, '').toLowerCase();
  if (value.length > 254 || !/^[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}$/.test(value) || value.includes('..')) return { value, problem: 'Enter a valid email address' };
  const at = value.split('@'), typo: Record<string, RegExp> = { 'gmail.com': /^(gmial|gmai|gmal|gmil|gamil|gnail|gmaill|gmail|ggmail)\.(com|con|co|cm|om|comm|cpm)$/, 'yahoo.com': /^(yaho|yahooo|yhoo|yaoo|yahoo)\.(com|con|cm|om|comm|cpm)$/, 'hotmail.com': /^(hotmial|hotmai|hotmal|hotmail)\.(com|con|cm|om|comm)$/, 'outlook.com': /^(outlok|outloook|outlook)\.(com|con|cm|om|comm)$/ };
  for (const [right, wrong] of Object.entries(typo)) if (at[1] !== right && wrong.test(at[1])) return { value, check: `The email ends in ${at[1]}. Did they mean ${right}?` };
  return { value };
}

// Nigerian mobile numbers are kept as 08012345678, as the application form does; numbers from other countries as +…
export function tidyPhone(x: unknown): Tidy {
  const typed = oneLine(x), raw = typed.replace(/[\s().\-/]/g, '');
  if (/^\d(\.\d+)?e\+?\d+$/i.test(typed.replace(/\s/g, ''))) return { value: typed, problem: 'The spreadsheet shortened this phone number. Format the Phone column as Text and type it again' };
  if (!/^\+?\d{7,16}$/.test(raw)) return { value: typed, problem: 'Enter a valid phone number' };
  const digits = raw.replace(/^\+|^00(?=[1-9])/, ''), abroad = /^(\+|00[1-9])/.test(raw), ng = digits.replace(/^234(?=0?[789][01]\d{8}$)/, '');
  if (/^0?[789][01]\d{8}$/.test(ng) && (!abroad || ng !== digits)) return { value: '0' + ng.replace(/^0/, '') };
  if (abroad && !digits.startsWith('234') && digits.length <= 15) return { value: '+' + digits };
  return { value: raw, check: `${raw} does not look like a Nigerian mobile number (11 digits, such as 08012345678)` };
}

export function tidyGender(x: unknown): Tidy {
  const t = oneLine(x).toLowerCase().replace(/\.$/, '');
  const value = ({ '': '', m: 'Male', male: 'Male', man: 'Male', f: 'Female', female: 'Female', woman: 'Female', other: 'Other', others: 'Other', 'prefer not to say': 'Prefer not to say' } as Record<string, string>)[t];
  return value === undefined ? { value: oneLine(x), problem: 'Gender must be Male, Female, Other or Prefer not to say' } : { value };
}

// Dates written with numbers only are read day first, as in Nigeria.
export function tidyBirthDate(x: unknown, now = new Date()): Tidy {
  const t = oneLine(x).replace(/(\d)(st|nd|rd|th)\b/gi, '$1').replace(/\b(\d{1,2}) of /i, '$1 ').replace(/,/g, ' ').replace(/\s+/g, ' ').trim(), typed = oneLine(x);
  if (!t) return { value: '' };
  const bad = { value: typed, problem: `“${typed.slice(0, 40)}” is not a date we can read. Write it like 21 September 2001 or 21/09/2001, day first` };
  let y = 0, m = 0, d = 0, p: RegExpMatchArray | null;
  if ((p = t.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})(?:[T ]00:00(?::00(?:\.0+)?)?Z?)?$/))) [y, m, d] = [+p[1], +p[2], +p[3]];
  else if ((p = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/))) [d, m, y] = [+p[1], +p[2], +p[3]];
  else if ((p = t.match(/^(\d{1,2})[-/. ]?([a-z]{3,9})\.?[-/. ]?(\d{4}|\d{2})$/i))) [d, m, y] = [+p[1], month(p[2]), +p[3]];
  else if ((p = t.match(/^([a-z]{3,9})\.?[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})$/i))) [m, d, y] = [month(p[1]), +p[2], +p[3]];
  else if (/^\d{5}$/.test(t)) { const k = new Date(Date.UTC(1899, 11, 30) + +t * 86400000); [y, m, d] = [k.getUTCFullYear(), k.getUTCMonth() + 1, k.getUTCDate()]; }   // Excel's own day number
  else return bad;
  if (y < 100) y += y > now.getUTCFullYear() % 100 ? 1900 : 2000;
  const k = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || m > 12 || k.getUTCMonth() !== m - 1 || k.getUTCDate() !== d) return { ...bad, problem: `“${typed.slice(0, 40)}” is not a real date. Write the day first, like 21/09/2001` };
  const value = `${y}-${pad(m)}-${pad(d)}`, age = now.getUTCFullYear() - y - (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d) ? 1 : 0);
  if (+k > +now || age > 110) return { value, problem: `Date of birth ${longDate(value)} cannot be right` };
  if (age < 16) return { value, problem: `Date of birth ${longDate(value)} makes this person ${age}. Students must be at least 16` };
  return age > 80 ? { value, check: `Date of birth ${longDate(value)} makes this person ${age}` } : { value };
}

export type Intake = { id: string; label: string; is_active?: boolean; opens_at?: string | null; closes_at?: string | null };
const when = (x: string) => {
  const t = oneLine(x).toLowerCase().replace(/\b(intake|batch|session|class|cohort|set|start|of|the)\b/g, ' ').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
  let p: RegExpMatchArray | null, m = 0, y = 0;
  if ((p = t.match(/^(\d{4})[-/. ](\d{1,2})(?:[-/. ]0?1)?$/))) [y, m] = [+p[1], +p[2]];
  else if ((p = t.match(/^(\d{1,2})[-/. ](\d{4})$/))) [m, y] = [+p[1], +p[2]];
  else if ((p = t.match(/^([a-z]{3,9})\.?[-/., ]*(\d{4}|\d{2})?$/))) [m, y] = [month(p[1]), +(p[2] || 0)];
  else if ((p = t.match(/^(\d{4})[-/., ]*([a-z]{3,9})\.?$/))) [y, m] = [+p[1], month(p[2])];
  return m >= 1 && m <= 12 ? { m, y: y && y < 100 ? y + 2000 : y } : null;
};
// "Sept", "september 2026" and "09/2026" find "September 2026". Two possible intakes are never guessed between.
export function tidyIntake(x: unknown, intakes: Intake[]): Tidy & { intake?: Intake } {
  const typed = oneLine(x), low = typed.toLowerCase();
  if (!typed) return { value: '', problem: 'Intake is empty' };
  let hit = intakes.filter((i) => String(i.id).toLowerCase() === low || oneLine(i.label).toLowerCase() === low);
  if (!hit.length) {
    const want = when(typed), edge = (t: string | null | undefined, other: number) => { const k = t ? new Date(t) : null; return k ? k.getUTCFullYear() * 12 + k.getUTCMonth() : other; };
    if (want) hit = intakes.filter((i) => { const has = when(i.label); if (!has || has.m !== want.m) return false; if (!want.y || !!has.y) return !want.y || want.y === has.y;
      const at = want.y * 12 + want.m - 1; return !!(i.opens_at && i.closes_at) && at >= edge(i.opens_at, 1e9) && at <= edge(i.closes_at, 0); });   // the label has no year: the intake's own dates decide
  }
  if (!hit.length) return { value: typed, problem: `No intake is called “${typed.slice(0, 40)}”. Use ${intakes.slice(0, 6).map((i) => i.label).join(', ') || 'an intake that exists'}` };
  if (hit.length > 1) return { value: typed, problem: `“${typed.slice(0, 40)}” could be ${hit.map((i) => i.label).join(' or ')}. Write the full name` };
  return { value: hit[0].label, intake: hit[0] };
}
export const intakeClosed = (i: Intake, now = Date.now()) => i.is_active === false || (!!i.closes_at && +new Date(i.closes_at) < now);
