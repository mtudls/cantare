variable "zone_id" {
  description = "Cloudflare Zone ID for mtudls.pl"
  type        = string
}

variable "account_id" {
  description = "Cloudflare Account ID owning the zone"
  type        = string
}

variable "hostname" {
  description = "Full production hostname for Cantare"
  type        = string
  default     = "cantare.mtudls.pl"
}

variable "record_name" {
  description = "DNS record name relative to the zone"
  type        = string
  default     = "cantare"
}

variable "origin_cname" {
  description = "Cloud Run domain-mapping CNAME target"
  type        = string
  default     = "ghs.googlehosted.com"
}

variable "proxied" {
  description = "Enable Cloudflare orange-cloud proxy. Defaults to false until Google Cloud Run cert renewal behind proxy is verified."
  type        = bool
  default     = false
}

variable "enable_ddos_low_override" {
  description = "Set zone-wide HTTP DDoS sensitivity to low (required on Free/Pro plans where path-scoped DDoS overrides are Enterprise-only)."
  type        = bool
  default     = true
}
