/**
 * AHCT exam-sitting concurrency test: up to 5,000 simultaneous candidates.
 *
 * STAGING ONLY, with synthetic candidates and written approval from the hosting
 * providers (Vercel, Supabase). Never point it at production.
 *
 * Each virtual user signs in to the Exam Portal, starts the paper, autosaves every
 * 10-20 seconds with an increasing sequence number, sends occasional supervision
 * events (including a deliberate retry of the same event id), and submits.
 *
 * Prepare: create one published exam with proctoring on and max_warnings >= 3, and
 * register candidates load0001@example.test ... load5000@example.test with IDs
 * LOAD-0001 ... LOAD-5000 (paste the list in the exam's Candidates tab).
 *
 *   SUPABASE_URL=https://<staging-ref>.supabase.co SUPABASE_ANON_KEY=<staging anon key> \
 *   EXAM_ID=<uuid> k6 run tests/load/exam-5000-concurrency.js
 *
 * k6 runs from few IP addresses, so set the staging Edge Function secret
 * EXAM_LOGIN_IP_LIMIT=20000 for the run and remove it afterwards.
 * Optional: PEAK=1000 for a smaller rehearsal first; HOLD=10m for a longer plateau.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const base = (__ENV.SUPABASE_URL || '').replace(/\/$/, '');
const key = __ENV.SUPABASE_ANON_KEY || '';
const examId = __ENV.EXAM_ID || '';
const peak = Number(__ENV.PEAK || 5000);
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || !key || !/^[0-9a-f-]{36}$/.test(examId)) throw new Error('Set staging SUPABASE_URL, SUPABASE_ANON_KEY and EXAM_ID.');
if (__ENV.I_CONFIRM_STAGING !== 'yes') throw new Error('Set I_CONFIRM_STAGING=yes to confirm this is a staging project with synthetic data.');

const duplicateWarnings = new Counter('duplicate_warning_counted');
export const options = {
  scenarios: {
    candidates: {
      executor: 'ramping-vus', startVUs: 0,
      stages: [
        { target: Math.round(peak * 0.2), duration: '2m' },
        { target: peak, duration: '3m' },
        { target: peak, duration: __ENV.HOLD || '5m' },
        { target: 0, duration: '1m' },
      ],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    'http_req_failed{action:save}': ['rate<0.01'],
    'http_req_duration{action:save}': ['p(95)<800'],
    'http_req_duration{action:login}': ['p(95)<1500'],
    'http_req_duration{action:proctor}': ['p(95)<800'],
    duplicate_warning_counted: ['count==0'],
  },
};

const FN = base + '/functions/v1/exam-portal';
const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
const post = (action, body) => http.post(FN, JSON.stringify({ action, ...body }), { headers, tags: { action }, timeout: '20s' });

export default function () {
  const n = String(((__VU - 1) % 5000) + 1).padStart(4, '0');
  const email = `load${n}@example.test`, ref = `LOAD-${n}`;
  const start = post('start', { email, id: ref, exam_id: examId });
  if (!check(start, { 'paper started or resumed': (r) => r.status === 200 })) { sleep(5); return; }
  const paper = start.json();
  const session = paper.session;
  const questions = paper.questions || [];
  let seq = Date.now();
  const answers = {};
  for (let i = 0; i < 8 && i < questions.length * 2; i++) {
    const q = questions[i % questions.length];
    if (q) answers[q.id] = q.kind === 'single' || q.kind === 'true_false' ? 0 : q.kind === 'multiple' ? [0] : 'Load test answer ' + i;
    const save = post('save', { session, answers, seq: ++seq });
    check(save, { 'saved': (r) => r.status === 200 });
    if (save.status === 409) return; // submitted or time up
    if (i === 3) {
      const id = `k6-${__VU}-${__ITER}-tab`;
      const first = post('proctor', { session, kind: 'tab_hidden', event_id: id });
      const retry = post('proctor', { session, kind: 'tab_hidden', event_id: id });
      if (first.status === 200 && retry.status === 200 && retry.json('warnings') !== first.json('warnings')) duplicateWarnings.add(1);
    }
    sleep(10 + Math.random() * 10);
  }
  check(post('submit', { session, answers }), { 'submitted': (r) => r.status === 200 || r.status === 409 });
  sleep(2);
}
