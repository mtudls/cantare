# Cantare — śpiewniki na żywo

Zsynchronizowana aplikacja PWA do wspólnego kolędowania. Jeden **prowadzący** tworzy pokój, a dowolna liczba **uczestników** dołącza 4-znakowym kodem lub skanując kod QR.

## Co wyróżnia Cantare?

- **Ekspresyjna typografia („Dyrygent Światłem”)** — zamiast klasycznego, „kiczowatego” przesuwającego się paska karaoke, każde słowo rozświetla się **w całości** dokładnie na swoim takcie, a jego blask, skala i delikatne uniesienie oddają **dynamikę śpiewu** (`pp` szeptem → `ff` pełnym głosem) oraz kontur melodii.
- **Fala oddechu i odliczanie 3-2-1** — subtelny złoty impuls przed frazami pozwala wszystkim nabrać tchu i wejść dokładnie razem.
- **Dwa tryby prowadzenia**:
  - **Z rytmem** — precyzyjna synchronizacja zegara (NTP-style ping/pong) między wszystkimi telefonami + regulacja tempa (`75%–125%`).
  - **Dyrygent** — ręczne prowadzenie wers po wersie (lub kliknięcie dowolnego słowa) jednym kciukiem, idealne do śpiewania *a cappella* lub z gitarą.
- **Opcjonalny podkład muzyczny i Kamerton (`♪ Ton`)** — wbudowany, ciepły syntezator Web Audio z prawdziwymi melodiami i akordami (działa również offline, bez plików MP3). Prowadzący może też zagrać sam ton początkowy, żeby wszyscy weszli w tonacji.
- **5 klasycznych polskich kolęd**: *Cicha noc*, *Wśród nocnej ciszy*, *Bóg się rodzi*, *Przybieżeli do Betlejem*, *Lulajże, Jezuniu* (z opcjonalnymi chwytami gitarowymi).
- **Zero zewnętrznych zależności** — czysty Node.js (HTTP + RFC 6455 WebSocket) + czysta aplikacja PWA (manifest, Service Worker, Wake Lock).

## Uruchomienie lokalne

```bash
npm start
```

Aplikacja uruchomi się pod adresem `http://localhost:3100` (port można zmienić przez `PORT=8080`).

## Wdrożenie na własnej domenie (HTTPS dla PWA)

> Aby przeglądarki mobilne (iOS Safari / Android Chrome) pozwoliły na instalację PWA oraz `Wake Lock`, domena powinna działać przez **HTTPS** (np. Caddy, Nginx + Certbot, Cloudflare, Railway lub Fly.io).

### Docker

```bash
docker build -t cantare .
docker run -d --name cantare -p 3100:3100 --restart unless-stopped cantare
```

### Przykładowa konfiguracja Caddy (automatyczne HTTPS + WebSocket)

```caddyfile
twojadomena.pl {
    reverse_proxy localhost:3100
}
```

## TODO na przyszłość

- **Świąteczny, generatywny kod QR** — stylowy kod QR w klimacie świątecznym (generowany generatywnie) przy zachowaniu maksymalnej skuteczności skanowania w każdych warunkach.
- **Skala Orszaku Trzech Króli (100–300 tys. osób)** — statyki PWA na Cloudflare Edge CDN (deploy < 10 s), binarny sygnał synchronizacji buforowany w CDN.
