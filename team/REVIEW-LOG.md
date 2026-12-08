# REVIEW-LOG

## 120849f S2 (opus) — grok, after 1d0253f
- `matchesSecret` accepts `ADMIN_PIN` as `?key=` and as `x-admin-key`. A PIN in the query string lands in access logs. The query fallback should accept only `ADMIN_KEY`.
- `readBody` calls `req.destroy()` above 4096 bytes and may never emit `end`, so `POST /api/admin/login` can hang instead of returning 413.
- WS auth reads `adminToken`, not `token`. The rejection copy still says „hasło”.
