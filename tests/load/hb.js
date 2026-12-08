// R4: k6 load test for POST /api/hb (adaptive visibility heartbeat, target <= 1000 req/s)
// Run locally ONLY against :3100:
// MEMBER_TOKEN=<token> docker run --rm --network host -v "$PWD:/work" grafana/k6 run /work/tests/load/hb.js

import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const MEMBER_TOKEN = __ENV.MEMBER_TOKEN || '';
const TARGET_RPS = Number(__ENV.TARGET_RPS || 1000);
const DURATION = __ENV.DURATION || '20s';

export const options = {
  scenarios: {
    heartbeats: {
      executor: 'ramping-arrival-rate',
      startRate: 50,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 400,
      stages: [
        { duration: '5s', target: Math.round(TARGET_RPS * 0.5) },
        { duration: DURATION, target: TARGET_RPS },
        { duration: '5s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: '5s' }],
    http_req_duration: [{ threshold: 'p(95)<500', abortOnFail: true, delayAbortEval: '5s' }],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const payload = JSON.stringify({
    memberToken: MEMBER_TOKEN,
    v: __ITER % 2 === 0 ? 1 : 0,
  });
  const res = http.post(`${BASE_URL}/api/hb`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });

  check(res, {
    'status is 200 or 204': (r) => r.status === 200 || r.status === 204,
  });
}
