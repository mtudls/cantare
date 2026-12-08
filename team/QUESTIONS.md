# Questions for the owner (Mateusz)

## Q1 (blocks Orszak scale, not the rehearsal): proxied Cloudflare DNS, option A or B?
Today `cantare.mtudls.pl` is a DNS-only (grey) CNAME to `ghs.googlehosted.com`. That means **no edge cache at all**, so none of the 100k numbers hold until it is proxied (orange).
- **A. Keep the Cloud Run domain mapping and switch the record to proxied.** Set SSL/TLS = Full (strict) and do not force an HTTPS redirect on `/.well-known/*`.
  - Simplest.
  - Risk: renewal of Google's managed certificate behind the proxy is **unverified**. If it fails, the origin cert expires in ≤90 days.
- **B. Proxied CNAME to `carmen-508498646114.europe-west1.run.app`, with an Origin Rule that overrides the Host header and SNI to the run.app host.**
  - There is no dependence on the domain mapping cert.
  - Needs the Origin Rule host override; check that your plan includes it.
- **Our recommendation:** B if the plan allows Host override, otherwise A plus a calendar check of the cert.
- **Either way, not before the 06:00 rehearsal:** a DNS change during the window risks the SSL backoff described in doc pitfall 4.

## Q2: Cloudflare plan, and may Bot Fight Mode go off for the whole `mtudls.pl` zone?
On Free, BFM cannot be skipped by any rule. It would challenge cue polls and break SW install. The alternative is Pro with Super Bot Fight Mode and a skip rule.

## Q3: May "sync < 2 s for 100k" be read as: start alignment < 100 ms (schedule-ahead) + cue propagation p95 < 2 s (worst ≈ 2.6 s)?
A strict 2 s worst case is impossible with Cloudflare's 1 s minimum edge TTL plus tower RTT. Dyrygent line taps at 100k arrive 1–2 s late, so we recommend Z rytmem for Orszak.

## Q4: May the singer waiting screen (before the start time) show the personal QR and transfer key as plain content (no buttons)?
