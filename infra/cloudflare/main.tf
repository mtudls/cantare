locals {
  host_expr = "(http.host eq \"${var.hostname}\")"
  app_paths_expr = join(" or ", [
    "http.request.uri.path eq \"/\"",
    "http.request.uri.path eq \"/index.html\"",
    "http.request.uri.path eq \"/v1\"",
    "http.request.uri.path eq \"/v2\"",
    "http.request.uri.path eq \"/v3\"",
    "http.request.uri.path eq \"/sw.js\"",
    "http.request.uri.path eq \"/manifest.webmanifest\"",
    "http.request.uri.path eq \"/cue.bin\"",
    "http.request.uri.path eq \"/api/join\"",
    "http.request.uri.path eq \"/api/hb\"",
    "http.request.uri.path eq \"/api/config\"",
    "http.request.uri.path eq \"/api/time\"",
    "http.request.uri.path eq \"/cdn-cgi/trace\"",
    "starts_with(http.request.uri.path, \"/js/\")",
    "starts_with(http.request.uri.path, \"/icons/\")",
    "starts_with(http.request.uri.path, \"/data/\")",
    "starts_with(http.request.uri.path, \"/api/logo/\")",
    "starts_with(http.request.uri.path, \"/i/\")",
    "starts_with(http.request.uri.path, \"/q/\")",
    "starts_with(http.request.uri.path, \"/c/\")",
  ])
}

# 1. DNS record (Option A): CNAME cantare -> ghs.googlehosted.com, proxied gated by var.proxied (default false)
resource "cloudflare_dns_record" "cantare" {
  zone_id = var.zone_id
  name    = var.record_name
  type    = "CNAME"
  content = var.origin_cname
  ttl     = 1 # Automatic
  proxied = var.proxied
  comment = "Cantare Cloud Run domain mapping (Option A)"
}

# 2. Zone SSL & safety settings (Full strict, no HTML rewriters that interfere with PWA/SW)
resource "cloudflare_zone_setting" "ssl" {
  zone_id    = var.zone_id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "rocket_loader" {
  zone_id    = var.zone_id
  setting_id = "rocket_loader"
  value      = "off"
}

resource "cloudflare_zone_setting" "email_obfuscation" {
  zone_id    = var.zone_id
  setting_id = "email_obfuscation"
  value      = "off"
}

resource "cloudflare_zone_setting" "always_online" {
  zone_id    = var.zone_id
  setting_id = "always_online"
  value      = "off"
}

# 3. Bot Fight Mode OFF (on Free plan BFM cannot be skipped by rule and breaks SW install & /cue.bin polling)
resource "cloudflare_bot_management" "cantare" {
  zone_id    = var.zone_id
  fight_mode = false
}

# 4. Smart Tiered Cache ON (collapses PoP revalidations so Cloud Run origin sees <10 req/s at 100k users)
resource "cloudflare_tiered_cache" "cantare" {
  zone_id = var.zone_id
  value   = "on"
}

# 5. Cache Rules: bypass dynamic/admin, cache /cue.bin (s-maxage=1, ignore cookies/query), cache statics + packs
resource "cloudflare_ruleset" "cache_rules" {
  zone_id     = var.zone_id
  name        = "Cantare Cache Rules"
  description = "Edge caching for /cue.bin, static shell and carol packs; bypass admin and write paths"
  kind        = "zone"
  phase       = "http_request_cache_settings"

  rules = [
    {
      ref         = "cantare_bypass_dynamic"
      description = "Bypass cache for admin, WS and write endpoints"
      expression  = "${local.host_expr} and (starts_with(http.request.uri.path, \"/admin\") or starts_with(http.request.uri.path, \"/api/admin/\") or http.request.uri.path eq \"/api/join\" or http.request.uri.path eq \"/api/hb\" or http.request.uri.path eq \"/api/time\" or http.request.uri.path eq \"/ws\")"
      action      = "set_cache_settings"
      enabled     = true
      action_parameters = {
        cache = false
      }
    },
    {
      ref         = "cantare_cache_cue"
      description = "Cache 48 B binary cue at edge (respect origin s-maxage=1, shared cache key)"
      expression  = "${local.host_expr} and http.request.uri.path eq \"/cue.bin\""
      action      = "set_cache_settings"
      enabled     = true
      action_parameters = {
        cache = true
        edge_ttl = {
          mode = "respect_origin"
        }
        cache_key = {
          custom_key = {
            query_string = {
              exclude = {
                all = true
              }
            }
          }
        }
      }
    },
    {
      ref         = "cantare_cache_static"
      description = "Cache PWA shell (including rewritten /index.html), icons and immutable carol packs respecting origin Cache-Control"
      expression  = "${local.host_expr} and (http.request.uri.path eq \"/\" or http.request.uri.path eq \"/index.html\" or http.request.uri.path eq \"/v1\" or http.request.uri.path eq \"/v2\" or http.request.uri.path eq \"/v3\" or http.request.uri.path eq \"/styles.css\" or http.request.uri.path eq \"/sw.js\" or http.request.uri.path eq \"/api/config\" or starts_with(http.request.uri.path, \"/js/\") or starts_with(http.request.uri.path, \"/icons/\") or starts_with(http.request.uri.path, \"/data/\"))"
      action      = "set_cache_settings"
      enabled     = true
      action_parameters = {
        cache = true
        edge_ttl = {
          mode = "respect_origin"
        }
      }
    },
  ]
}

# 6. Configuration Rules: Security Level = essentially_off & Browser Integrity Check off on app/cue paths;
#    preserve HTTP-01 ACME challenge path for Cloud Run certificate renewal.
resource "cloudflare_ruleset" "config_rules" {
  zone_id     = var.zone_id
  name        = "Cantare Configuration Rules"
  description = "Disable JS challenges/BIC on PWA & cue paths; keep ACME challenge unobstructed"
  kind        = "zone"
  phase       = "http_config_settings"

  rules = [
    {
      ref         = "cantare_app_no_challenge"
      description = "Essentially Off security level & BIC off on Cantare PWA and cue endpoints"
      expression  = "${local.host_expr} and (${local.app_paths_expr})"
      action      = "set_config"
      enabled     = true
      action_parameters = {
        security_level = "essentially_off"
        bic            = false
      }
    },
    {
      ref         = "cantare_acme_passthrough"
      description = "Do not rewrite HTTP-01 ACME challenge for Cloud Run managed cert renewal"
      expression  = "${local.host_expr} and starts_with(http.request.uri.path, \"/.well-known/acme-challenge/\")"
      action      = "set_config"
      enabled     = true
      action_parameters = {
        automatic_https_rewrites = false
        security_level           = "essentially_off"
        bic                      = false
      }
    },
  ]
}

# 7. Transform Rule (URL Rewrite): collapse /i/*, /q/*, /c/* onto /index.html so QR links share one edge cache key
resource "cloudflare_ruleset" "rewrite_rules" {
  zone_id     = var.zone_id
  name        = "Cantare URL Rewrite Rules"
  description = "Rewrite personal invite/QR/handoff paths to /index.html for shared edge cache key"
  kind        = "zone"
  phase       = "http_request_transform"

  rules = [
    {
      ref         = "cantare_spa_rewrite"
      description = "Rewrite /i/*, /q/*, /c/* to /index.html"
      expression  = "${local.host_expr} and (starts_with(http.request.uri.path, \"/i/\") or starts_with(http.request.uri.path, \"/q/\") or starts_with(http.request.uri.path, \"/c/\"))"
      action      = "rewrite"
      enabled     = true
      action_parameters = {
        uri = {
          path = {
            value = "/index.html"
          }
        }
      }
    },
  ]
}

# 8. HTTP DDoS Override: lower sensitivity for high-volume CGNAT crowds polling /cue.bin.
#    Note: Free/Pro plans only allow zone-wide expression "true" (path-scoped DDoS overrides require Enterprise).
resource "cloudflare_ruleset" "ddos_override" {
  count       = var.enable_ddos_low_override ? 1 : 0
  zone_id     = var.zone_id
  name        = "Cantare HTTP DDoS Override"
  description = "Prevent false-positive L7 DDoS mitigation on high-volume /cue.bin polling from CGNAT"
  kind        = "zone"
  phase       = "ddos_l7"

  rules = [
    {
      ref         = "cantare_ddos_low"
      description = "Zone-wide low HTTP DDoS sensitivity (Free/Pro compatible)"
      expression  = "true"
      action      = "execute"
      enabled     = true
      action_parameters = {
        id = "4d21379b4f9f4bb088e0729962c8b3cf"
        overrides = {
          sensitivity_level = "low"
        }
      }
    },
  ]
}
