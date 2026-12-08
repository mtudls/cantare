// Load shedding for the origin (D6): measured event-loop lag and requests in flight.
// When either is over its limit, admission endpoints answer 503 + Retry-After (2-10 s, random)
// and the client retries in the background on its own.
const envNum = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const LAG_LIMIT_MS = envNum(process.env.SHED_LAG_MS, 100);
const INFLIGHT_LIMIT = envNum(process.env.SHED_INFLIGHT, 400);
const TICK_MS = 50;

let lagMs = 0;
let expected = performance.now() + TICK_MS;
const timer = setInterval(() => {
  const now = performance.now();
  const lag = Math.max(0, now - expected);
  lagMs = lag > lagMs ? lag : lagMs * 0.8 + lag * 0.2; // fast attack, slow release
  expected = now + TICK_MS;
}, TICK_MS);
timer.unref?.();

let inflight = 0;

export function loadState() {
  return { lagMs: Math.round(lagMs), inflight };
}

export function overloaded() {
  return lagMs > LAG_LIMIT_MS || inflight >= INFLIGHT_LIMIT;
}

/** Retry-After seconds, spread 2-10 so retries do not come back as one wave. */
export function retryAfterSec() {
  return 2 + Math.floor(Math.random() * 9);
}

/** Track a request for the in-flight count; returns a release function. */
export function enter() {
  inflight += 1;
  let done = false;
  return () => {
    if (!done) {
      done = true;
      inflight -= 1;
    }
  };
}
