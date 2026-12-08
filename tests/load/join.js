// R4: k6 load test for POST /api/join (idempotent join + graceful 503 Retry-After shedding)
// Run locally ONLY against :3100 (never blast joins at production):
// INVITE_TOKEN=<token> docker run --rm --network host -v "$PWD:/work" grafana/k6 run /work/tests/load/join.js

import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const INVITE_TOKEN = __ENV.INVITE_TOKEN || '';
const TARGET_RPS = Number(__ENV.TARGET_RPS || 1700);
const DURATION = __ENV.DURATION || '30s';

const shedCount = new Counter('join_shed_503');

export const options = {
  scenarios: {
    joins: {
      executor: 'ramping-arrival-rate',
      startRate: 50,
      timeUnit: '1s',
      preAllocatedVUs: 150,
      maxVUs: 600,
      stages: [
        { duration: '5s', target: Math.round(TARGET_RPS * 0.5) },
        { duration: DURATION, target: TARGET_RPS },
        { duration: '5s', target: 0 },
      ],
    },
  },
  thresholds: {
    checks: [{ threshold: 'rate>0.99', abortOnFail: true, delayAbortEval: '5s' }],
    http_req_duration: [{ threshold: 'p(95)<500', abortOnFail: true, delayAbortEval: '5s' }],
  },
};

export default function () {
  const tok = `k6-${__VU}-${__ITER}-${Date.now()}`.padEnd(32, '0').slice(0, 48);
  const payload = JSON.stringify({
    invite: INVITE_TOKEN,
    memberToken: tok,
    name: `K6_${__VU}_${__ITER}`,
    anonymous: false,
    method: 'link',
  });

  const res = http.post(`${BASE_URL}/api/join`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });

  if (res.status === 503) shedCount.add(1);

  check(res, {
    'admitted (200/201) or shed cleanly (503 with Retry-After)': (r) =>
      r.status === 200 ||
      r.status === 201 ||
      (r.status === 503 && Boolean(r.headers['Retry-After'])),
  });
}
