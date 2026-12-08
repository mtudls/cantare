// R4: k6 load test for GET /cue.bin (48 B binary cue + ETag 304)
// Run locally: docker run --rm --network host -v "$PWD:/work" grafana/k6 run /work/tests/load/cue.js
// CF smoke (read HIT ratio only, <=200 req/s): TARGET_RPS=100 DURATION=30s BASE_URL=https://cantare.mtudls.pl k6 run ...

import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3100';
const TARGET_RPS = Number(__ENV.TARGET_RPS || 1500);
const DURATION = __ENV.DURATION || '20s';

export const options = {
  scenarios: {
    cue_poll: {
      executor: 'ramping-arrival-rate',
      startRate: Math.max(10, Math.round(TARGET_RPS * 0.1)),
      timeUnit: '1s',
      preAllocatedVUs: Math.min(400, Math.max(50, Math.round(TARGET_RPS / 10))),
      maxVUs: Math.min(1000, Math.max(100, Math.round(TARGET_RPS / 4))),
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

let lastEtag = '';

export default function () {
  const headers = lastEtag ? { 'If-None-Match': lastEtag } : {};
  const res = http.get(`${BASE_URL}/cue.bin`, { headers, responseType: 'binary' });

  if (res.status === 200 && res.headers.Etag) {
    lastEtag = res.headers.Etag;
  }

  check(res, {
    'status is 200 or 304': (r) => r.status === 200 || r.status === 304,
    '200 body is 48 bytes': (r) => r.status !== 200 || (r.body && r.body.byteLength === 48),
  });
}
