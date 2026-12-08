# Cantare — Cloudflare Terraform (`infra/cloudflare/`)

Manages Cloudflare Option A configuration for **https://cantare.mtudls.pl** using the official `cloudflare/cloudflare` v5 provider (`~> 5.0`).

> **Do NOT apply tonight during the rehearsal window.** `var.proxied` defaults to `false` (grey cloud) so the existing Cloud Run domain mapping stays untouched until certificate renewal behind the proxy is verified.

## What this configures
- `cloudflare_dns_record.cantare` — `CNAME cantare -> ghs.googlehosted.com` (`proxied = var.proxied`, default `false`).
- `cloudflare_zone_setting` — SSL **Full (strict)**; Rocket Loader, Email Obfuscation, and Always Online **off**.
- `cloudflare_bot_management.cantare` — **Bot Fight Mode off** (Free plan BFM cannot be skipped by rule and breaks SW install & `/cue.bin` polling).
- `cloudflare_tiered_cache.cantare` — **Smart Tiered Cache on** (collapses PoP revalidations to `< 10 req/s` at Cloud Run).
- `cloudflare_ruleset.cache_rules` — caches `/cue.bin` (respect origin `s-maxage=1`, ignores query string), caches static shell (including `/index.html` after URL rewrite) + immutable `/data/pack.*`, bypasses `/admin*`, `/api/admin/*`, `/api/join`, `/api/hb`, `/api/time`, `/ws`.
- `cloudflare_ruleset.config_rules` — `Security Level = essentially_off` and `Browser Integrity Check = off` on app/cue/SW paths; unobstructed `/.well-known/acme-challenge/*`.
- `cloudflare_ruleset.rewrite_rules` — rewrites `/i/*`, `/q/*`, `/c/*` → `/index.html` so personal QR links share one edge cache key.
- `cloudflare_ruleset.ddos_override` — zone-wide HTTP DDoS sensitivity `low` (Free/Pro compatible, gated by `var.enable_ddos_low_override`, default `true`) for Polish MNO CGNAT crowds.

## Minimal Cloudflare API Token Permissions
Create a scoped API Token in Cloudflare Dashboard (*My Profile → API Tokens → Create Custom Token*) scoped to **only the `mtudls.pl` zone**:

| Scope | Resource | Permission |
|---|---|---|
| Zone | DNS | Edit |
| Zone | Zone Settings | Edit |
| Zone | Bot Management | Edit |
| Zone | Cache Rules | Edit |
| Zone | Config Rules | Edit |
| Zone | Transform Rules | Edit |
| Zone | Zone WAF / DDoS Protection | Edit |

Export the token in your shell — **never commit it or put it in `.tfvars`**:
```bash
export CLOUDFLARE_API_TOKEN="..."
```

## Plan & Apply Steps (with Certificate-Renewal Verification)

1. **Create local `terraform.tfvars`** (gitignored via `*.tfvars`):
   ```hcl
   zone_id    = "<mtudls.pl zone id>"
   account_id = "<cloudflare account id>"
   proxied    = false
   ```
2. **Import the existing `cantare` CNAME** so Terraform adopts it cleanly instead of recreating it:
   ```bash
   cd infra/cloudflare
   terraform init
   terraform import cloudflare_dns_record.cantare "<zone_id>/<existing_record_id>"
   terraform plan
   ```
3. **Apply rules first with `proxied = false`:**
   ```bash
   terraform apply
   ```
4. **Verify Google-managed Cloud Run certificate renewal before permanent cutover:**
   - Flip `proxied = true` in `terraform.tfvars` during a non-event test window and run `terraform apply`.
   - Confirm in GCP Console (*Cloud Run → Domain Mappings → `cantare.mtudls.pl`*) that TLS status stays `READY` with no renewal backoff, and verify edge headers:
     ```bash
     curl -sI https://cantare.mtudls.pl/cue.bin | grep -iE 'HTTP/|cf-cache-status|etag|cache-control'
     # 2nd request must return: cf-cache-status: HIT
     curl -s https://cantare.mtudls.pl/cdn-cgi/trace | grep '^ts='
     ```
   - If certificate renewal fails behind the proxy, set `proxied = false` immediately and run `terraform apply` (or switch to Option B with an Origin Rule to `*.run.app`).
