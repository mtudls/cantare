# Cantare — śpiewniki na żywo

Zsynchronizowana aplikacja PWA do wspólnego kolędowania. Jedno **kolędowanie** na raz: administrator ustala czas, prowadzący prowadzi, a kolędnicy widzą rozświetlane słowa w tym samym momencie na wszystkich telefonach. Kolędnicy nie mają żadnych przycisków.

Produkcja: **https://cantare.mtudls.pl** (Cloud Run `carmen`, `europe-west1`, projekt `carmen-mtudls`). Linki w aplikacji zawsze budujemy z `location.origin`.

## Co potrafi

- **„Dyrygent Światłem”** — całe słowa rozświetlają się na swoim takcie; dynamika `pp`–`ff`, kontur melodii, łuk oddechu, odliczanie 3‑2‑1. Tryby **Z rytmem** (synchronizacja zegara, tempo 75–125%) i **Dyrygent** (stuknięcie = następny wers).
- **Wejście tylko z zaproszenia** — link lub QR, imię albo „Wejdź anonimowo”, 12‑literowy klucz konta do przeniesienia na inny telefon. Bez kodów i bez wybierania: każdy trafia do jednego kolędowania.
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
