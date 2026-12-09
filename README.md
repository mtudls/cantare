# Cantare — śpiewniki na żywo

Zsynchronizowana aplikacja PWA do wspólnego kolędowania. Jedno **kolędowanie** na raz: administrator ustala czas, prowadzący prowadzi, a kolędnicy widzą rozświetlane słowa w tym samym momencie na wszystkich telefonach. Kolędnicy nie mają żadnych przycisków.

Produkcja: **https://cantare.mtudls.pl** (Cloud Run `carmen`, `europe-west1`, projekt `carmen-mtudls`). Linki w aplikacji zawsze budujemy z `location.origin`.

## Co potrafi

- **„Dyrygent Światłem”** — całe słowa rozświetlają się na swoim takcie; dynamika `pp`–`ff`, kontur melodii, łuk oddechu, odliczanie 3‑2‑1. Tryby **Z rytmem** (synchronizacja zegara, tempo 75–125%) i **Dyrygent** (stuknięcie = następny wers).
- **Wejście tylko z zaproszenia** — link lub QR, imię albo „Wejdź anonimowo”, „Przenieś moją aplikację na inne urządzenie” (jednorazowy kod QR/link `/m/…`, ważny 10 min). Bez kodów i bez wybierania: każdy trafia do jednego kolędowania.
- **Przekazanie prowadzenia** — prowadzący pokazuje kod QR, druga osoba go skanuje i prowadzi to samo kolędowanie; prowadzący może w każdej chwili „Odebrać prowadzenie”.
- **Zero danych osobowych** — zapisujemy tylko graf zaproszeń (id, imię/Anonim, rodzic, głębokość, metoda, etykieta linku, czas dołączenia, statystyki, linki). Żadnych IP, UA, systemu, ekranu, strefy, języka, `lastSeenAt`. „Aplikacja na ekranie” (pierścień w panelu) to 1 bit trzymany tylko w pamięci.
- **Kolędy** — 5 ręcznie zsynchronizowanych kolęd w aplikacji + ~258 tekstów z koledy.eu (za zgodą właściciela) w osobnym, buforowanym pliku `/data/pack.<wersja>.json`, z automatycznym rytmem sylabowym.

## Panel administratora (`/admin`, laptop)

Logowanie **PIN‑em** (`ADMIN_PIN`). Zakładki:

- **Drzewko** — drzewo zaproszeń w kształcie choinki (gwiazda = założyciel), ścieżki zaproszeń (złote = link, zielone przerywane = QR), przełącznik „Tylko diody”, pierścień = aplikacja otwarta na ekranie, legenda pod drzewem. Komunikat dla kolędników, logo PWA.
- **Kolędowanie** — czas od–do, wyprzedzenie startu (2,5 s / 15 s / 45 s), **test kolorów Orszaku** (tylko administrator), kod QR „Ustaw prowadzącego”, „Odbierz prowadzenie”.
- **Kolędy** — dodawanie, edycja, ukrywanie; **OCR ze zdjęcia** (tesseract.js, język polski, ładowany dopiero na żądanie, nigdy w aplikacji kolędnika).
- **Etykiety** — każdy napis interfejsu można zmienić (np. „Prowadzący kolędowanie”). Słowo „pokój” jest odrzucane: w interfejsie zawsze „kolędowanie”.

## Uruchomienie lokalne

```bash
echo 'ADMIN_PIN=1234' > .env   # .env jest w .gitignore; nigdy go nie commituj
npm start                      # http://localhost:3100
npm test                       # testy (node --test, bez zależności)
```

| Zmienna | Znaczenie |
|---|---|
| `ADMIN_PIN` | PIN do `/admin` (wczytywany z `.env` lub środowiska). Bez `ADMIN_PIN` i `ADMIN_KEY` panel jest wyłączony. |
| `ADMIN_KEY` | Długi klucz awaryjny dla skryptów (`x-admin-key`). PIN nigdy nie działa w nagłówku ani w adresie. |
| `UX_DEFAULT` | Wariant pod `/` (`1`, `2`, `3` lub `v1`…). Domyślnie `1`. |
| `DATA_DIR` | Katalog danych (domyślnie `./data`; na Cloud Run `/app/data` z GCS FUSE). |
| `PORT`, `HOST` | Domyślnie `3100`, `0.0.0.0`. |

## Adresy

| Ścieżka | Co |
|---|---|
| `/`, `/v1`, `/v2`, `/v3` | Aplikacja (wariant UX; `/` = `UX_DEFAULT`, bez przekierowania) |
| `/i/<token>`, `/q/<token>` | Zaproszenie przez link / osobisty QR |
| `/c/<bilet>` | Przekazanie prowadzenia (jednorazowe, 120 s; „Ustaw prowadzącego” 10 min) |
| `/admin` | Panel administratora |
| `/api/config` | Etykiety, komunikat, czas kolędowania, wersja pakietu kolęd |
| `/data/pack-meta.json`, `/data/pack.<v>.json` | Pakiet kolęd (niezmienny, `immutable`) |
| `/api/health` | Stan serwera (bez danych osobowych) |

## Cloud Run (wdraża koordynator, za zgodą właściciela)

```
--region=europe-west1 --max-instances=1 --min-instances=1 --concurrency=1000
--cpu=2 --memory=1Gi --no-cpu-throttling
--set-env-vars=DATA_DIR=/app/data   # ADMIN_PIN jako sekret, nie w obrazie
```

Stan jednego kolędowania jest w pamięci i w `DATA_DIR/session.json` (zapisywany przy każdej zmianie i przy `SIGTERM`), więc wdrożenie nowej wersji nie przerywa kolędowania. `max-instances=1`, bo stan jest w pamięci jednej instancji.

## Zmiany w v017

- Jedno kolędowanie bez kodów; kolędnicy bez przycisków; czas kolędowania i wyprzedzenie startu ustawia administrator.
- Przekazywanie prowadzenia kodem QR i odbieranie go w każdej chwili.
- Logowanie PIN‑em (blokada po 5 błędnych próbach), `ADMIN_KEY` tylko jako klucz awaryjny; sekrety nigdy w logach ani w obrazie Dockera.
- Test kolorów Orszaku tylko dla administratora.
- Edytowalne etykiety, drzewko‑choinka z diodami i pierścieniem widoczności, kolędy z koledy.eu, dodawanie kolęd i OCR.
- Warianty `/v1`–`/v3`.

## Cloudflare — konfiguracja pod skalę Orszaku (100 tys. osób)

> **Uwaga:** na małą próbę / domowe kolędowanie rekord `cantare.mtudls.pl` może pozostać **DNS only** (szara chmurka). **Nie przełączaj na proxy w trakcie próby** (ryzyko backoffu certyfikatu Cloud Run). Przed Orszakiem włącz **Opcję A** poniżej i zweryfikuj odnawianie certyfikatu.

### Krok po kroku (Opcja A — proxy przed Cloud Run domain mapping)

1. **SSL/TLS → Overview:** ustaw tryb **Full (strict)**.
2. **Weryfikacja odnawiania certyfikatu Google (zanim przełączysz na stałe):**
   - Włącz **SSL/TLS → Edge Certificates → Always Use HTTPS: OFF** dla ścieżki `/.well-known/acme-challenge/*` (Configuration Rule: `Automatic HTTPS Rewrites = Off`, bez wymuszonego przekierowania na `/.well-known/*`), aby HTTP-01 challenge Cloud Run przechodził przez proxy do `ghs.googlehosted.com`.
   - Po przełączeniu `CNAME cantare -> ghs.googlehosted.com` na **Proxied (pomarańczowa chmurka)** odczekaj okno testowe i sprawdź w GCP Console (`Cloud Run → Domain Mappings → cantare.mtudls.pl`), że stan certyfikatu pozostaje `READY` (bez błędu odnawiania) oraz:
     ```bash
     curl -sI https://cantare.mtudls.pl/api/health | grep -iE 'HTTP/|cf-ray|server'
     ```
3. **Bot Fight Mode (krytyczne dla PWA i pollingu):**
   - Na planie **Free** Bot Fight Mode działa na całą strefę `mtudls.pl` i **żadna reguła WAF nie może go ominąć**. Challenge JS blokuje `fetch('/cue.bin')` i instalację Service Workera (zbuforowana strona challenge psuje aplikację).
   - **Wyłącz Bot Fight Mode** w *Security → Bots* (albo na planie Pro użyj Super Bot Fight Mode z regułą Skip dla ścieżek aplikacji).
   - Wyłącz również: **I'm Under Attack**, **Rocket Loader**, **Email Address Obfuscation**, **Always Online**.
4. **Configuration Rule** (ścieżki: `/`, `/v1`, `/v2`, `/v3`, `/i/*`, `/q/*`, `/c/*`, `/sw.js`, `/manifest.webmanifest`, `/js/*`, `/icons/*`, `/data/*`, `/cue.bin`, `/api/join`, `/api/hb`, `/api/config`, `/api/logo/*`, `/cdn-cgi/trace`):
   - **Security Level:** `Essentially Off`
   - **Browser Integrity Check:** `Off`
5. **Transform Rule (URL Rewrite):**
   - Przepisz `/i/*`, `/q/*`, `/c/*`, `/m/*` → `/index.html` (zachowaj oryginalny URL w przeglądarce). Bez tego każdy osobisty kod QR ma własny klucz cache i uderza w origin.
6. **Cache Rules + Tiered Cache:**
   - Włącz **Caching → Tiered Cache → Smart Tiered Cache** (darmowe; łączy żądania z PoP-ów do originu do <10 req/s).
   - `/cue.bin`: **Eligible for cache**, Edge TTL = *Respect origin* (`s-maxage=1`), klucz cache **ignoruje ciasteczka i query string**.
   - Pliki statyczne (`/`, `/v1`–`/v3`, `/js/*`, `/styles.css`, `/icons/*`, `/data/pack.*`, `/data/pack-meta.json`): **Cache Everything**, Edge TTL = *Respect origin*.
   - **Bypass cache:** `/admin*`, `/api/admin/*`, `/api/join`, `/api/hb`, `/ws`.
7. **WAF / Rate Limiting (pułapka CGNAT!):**
   - Polscy operatorzy komórkowi (Play, Orange, Plus, T-Mobile) używają **CGNAT** — nawet ~10 000 telefonów na jednym placu wychodzi z jednego publicznego IPv4 i wygląda jak jeden klient robiący 10 000 req/s.
   - **Nigdy nie ustawiaj limitu per-IP na ścieżkach publicznych** (`/cue.bin`, `/api/join`, `/api/hb`, statyki).
   - Jedyną regułę rate-limit ustaw na `/api/admin/*`: **10 req/min/IP** (ponad serwerową blokadą po 5 błędnych PIN-ach).
8. **HTTP DDoS Override:**
   - W *Security → DDoS → HTTP DDoS attack protection* dodaj override dla `/cue.bin`: czułość **Low** (lub akcja **Log**), aby legalny ruch 100k req/s na jeden URL nie uruchomił mitygacji.
9. **Szybka weryfikacja po przełączeniu:**
   ```bash
   curl -sI https://cantare.mtudls.pl/cue.bin | grep -iE 'cf-cache-status|etag|cache-control'
   # Drugie wywołanie musi zwrócić: cf-cache-status: HIT
   curl -s https://cantare.mtudls.pl/cdn-cgi/trace | grep '^ts='
   ```

## Ryzyko przeciążenia stacji bazowych (nie blokowanie przez ISP)

Przy 100 tys. osób w jednym miejscu (np. warszawski Orszak Trzech Króli) realnym wąskim gardłem **nie jest** blokowanie ruchu przez operatorów ani przepustowość w MB/s (sygnał `/cue.bin` ma 48 B, a nagłówki całego tłumu to ok. 50 MB/s), lecz **sygnalizacja radiowa LTE/5G (PRACH i limity RRC-connected)**:

- Jeden sektor LTE obsługuje naraz ok. **200–600 aktywnych urządzeń (RRC-connected)**; 100 tys. osób na placu dzieli ~20–60 sektorów (plus ewentualne stacje mobilne COW).
- Przy odpytywaniu co 1 s na sektor przypada 1 700–5 000 żądań/s — sygnalizacja wybudzania radia zatyka się znacznie wcześniej niż pasmo, powodując falowe timeouty.
- Instalacja 100 tys. aplikacji w minutę na placu jest wykonalna po stronie CDN (~0,9 Gbit/s w brotli), ale **nierealna na zatkanych sektorach radiowych**.

### Środki zaradcze wbudowane w Cantare i organizacyjne
1. **Instalacja przed wydarzeniem:** linki i kody QR na plakatach dni wcześniej — w dniu Orszaku powłoka i paczka kolęd są już w pamięci podręcznej PWA (Service Worker).
2. **Wyprzedzenie startu (schedule-ahead 15–45 s):** wystarczy, że telefon odbierze *jeden* 48-bajtowy pakiet przed startem — całą 3-minutową kolędę zaśpiewa już w 100% offline, nawet jeśli zasięg całkowicie zniknie.
3. **Losowa faza + jitter i cisza w tle:** odpytywanie zatrzymuje się, gdy ekran jest zgaszony lub aplikacja w tle (`document.hidden`).
4. **Tryb oszczędny (`pollHint = 5 s`):** administrator może spowolnić polling podczas trwania kolędy, gdy sektory się duszą.
5. **Brak stałych WebSocketów dla kolędników** w trybie Orszaku (powyżej `WS_MAX=300` telefony przechodzą na polling `/cue.bin`).
6. **Automatyczne kolejkowanie bez ręcznego odświeżania:** przy przeciążeniu zapisu do grafu (503 + `Retry-After`) kolędnik od razu śpiewa, a rejestracja ponawia się w tle.
7. **Łącze prowadzącego i administratora:** nie-komórkowe (Wi-Fi sceniczne / router kablowy).
8. **Stacje mobilne (COW):** organizatorzy powinni zgłosić imprezę masową operatorom z wyprzedzeniem.
