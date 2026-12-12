# Adeste.art

Adeste powstaje z zachwytu nad miłością, z jaką Bóg przychodzi do człowieka, i z pragnienia, aby przez ten zachwyt ludziom było łatwiej kochać się nawzajem.

W Grocie Narodzenia w Betlejem pielgrzymi z różnych krajów zaśpiewali razem *Adeste fideles*. Z tego doświadczenia wyrosła myśl, by wspólny śpiew mógł nieść taką samą radość do domu, parafii i na ulicę.

## Karta ideowa

1. **Wcielenie.** W centrum jest Pan Jezus, Jego bezbronna ufność, ubóstwo i miłość do człowieka. Szanujemy katolicką liturgię, polskie tradycje i skarby innych narodów.
2. **Świeca.** Przy jej świetle lepiej widać twarz bliskiego. Możliwość podniesienia wzroku znad telefonu jest jednym z naszych sprawdzianów.
3. **Studnia.** Do śpiewania wystarcza prosty gest. Głębiej można odkryć sens słów, usłyszeć Ewangelię i pozostać w ciszy.
4. **Stajenka i Hostia.** Czułość Świętej Rodziny oraz cichość formy wyznaczają miarę oprawy. W czasie modlitwy dajemy pierwszeństwo tekstowi.
5. **Dobry gospodarz.** Czekamy na inicjatywę człowieka. Wyjaśniamy, co stanie się po jego decyzji. Szanujemy granice. Miłość jest bezwarunkowa, bliskość wymaga zaufania.
6. **Dar.** Darmowy dostęp, brak reklamy, rankingu i przymusu działania. Pamiątki należą do rodzin. Sukcesem jest dzień, kiedy rodzina potrafi już śpiewać razem przy własnym drukowanym śpiewniku.

## Jak przeprowadzić pierwszą próbę

Uruchom `npm start` i otwórz [Adeste w domu](http://localhost:3100/adeste/) w dwóch przeglądarkach. Nie trzeba ustawiać PIN-u. Użyj testowego katalogu danych przy niezależnej próbie. Na telefonie adres musi prowadzić do tego samego serwera, a mikrofon i zapis aplikacji do pracy bez sieci wymagają HTTPS albo lokalnego środowiska na urządzeniu.

1. Wybierz **Zaproś do wspólnego śpiewu**. Gość skanuje kod. **Poleć samą aplikację** przekazuje wyłącznie adres śpiewnika.
2. Wybierz **Adeste fideles**. Gość może odsłonić sens słów w jednym z sześciu języków. Interfejs pozostaje polski.
3. W trybie ręcznym gość może zaproponować rodzinną wersję zwrotki. Propozycję widzi prowadzący. Po zatwierdzeniu tekst widzą wszyscy do zmiany zwrotki. Wydruk edytuje się osobno.
4. Wróć do wyboru. W Domowej kapeli można wybrać lokalny bębenek lub dzwonek. Wybierz **Cicha noc** i rozpocznij śpiew w rytmie. Wspólny start następuje po 5 s. Każdy telefon liczy dalszą pozycję z zegara i dostarczonego wcześniej tekstu. Zmiana prowadzenia lub pieśni wymaga łączności.
5. Przed śpiewem, po uzyskaniu zgody obecnych, można rozpocząć nagrywanie. Po zakończeniu pobierz plik. Kopia w przeglądarce może zniknąć przy czyszczeniu danych.
6. Świadome zakończenie otwiera Echo kolędy. W dniach 24 i 25 grudnia można sprawdzić ogłoszenia parafii lub przejść do wyszukiwarki Mszy. Godzinę Pasterki wpisuje człowiek. Godzina wcześniej jest propozycją z zapasem. [Kan. 919](https://www.vatican.va/archive/cod-iuris-canonici/eng/documents/cic_lib4-cann879-958_en.html) określa godzinę przed Komunią.
7. Spróbuj stworzyć kartkę ze swoimi życzeniami oraz śpiewnik w dwóch odmianach graficznych. Oryginał zdjęcia i treść wiadomości nie są wysyłane do serwera Adeste.

## Rytm roku

W Polsce włączamy Adeste w pierwszą niedzielę Adwentu. Przejście na wieczór wigilijny o 16.00 czasu urządzenia jest umowną decyzją interfejsu. [Oktawa](https://www.usccb.org/prayer-and-worship/liturgical-year/christmas/christmas-january-1) kończy się 1 stycznia. Rozróżniamy święto Chrztu Pańskiego i [polski zwyczaj do 2 lutego](https://episkopat.pl/doc/176477.dzis-niedziela-chrztu-panskiego-w-liturgii-konczy-sie-okres-bozego-narodzenia). Wybór końca sezonu i deklaracja pielgrzymki do Betlejem są dostępne w kalendarzu. Po sezonie pozostają próbka i archiwum. Ustawienia są lokalne dla adresu. Brakuje jeszcze odrębnych kalendarzy krajów przenoszących obchody Objawienia Pańskiego.

## Dwie skale

- `/adeste/index.html` służy niewielkim grupom. Własny kod QR z losowym identyfikatorem we fragmencie URL, bez wpisu do drzewa Cantare. Każdy posiadacz zaproszenia może śledzić tekst i zgłosić propozycję. Rozsyłaj tylko zaufanym osobom. Prowadzący zachowuje osobny klucz na czas sesji karty. Nie udostępniaj tej karty innym osobom.
- `/adeste/orszak/index.html` jest propozycją pilotażu, bez oficjalnych znaków. Odbiera publiczny sygnał Cantare z `/cue.bin` dopiero po dołączeniu. Na trasę przygotowano pięć ręcznie opracowanych kolęd. Inne teksty wymagają rozszerzenia zestawu przed próbą. Poza sygnałem można otworzyć każdy z pięciu tekstów. Widok nie wysyła meldunków uczestników.
- Na domenie `adeste.art` główny adres prowadzi do Adeste. Lokalny `/` i dotychczasowe zaproszenia pozostają w Cantare. Wdrożenie, konfiguracja DNS, CDN i potwierdzenie współpracy z organizatorem są osobnymi działaniami.

## Dane i ograniczenia

- Brak kont i analityki w module Adeste. `POST /api/adeste` używa pamięci jednego procesu. Restart kończy spotkania. Identyfikatory spotkań, stan, wybrana zwrotka i propozycje nie trafiają do plików. Operator infrastruktury może niezależnie przetwarzać dane połączeń. Klasyczne Cantare ma odrębny mechanizm trwałego grafu zaproszeń.
- Pilot ogranicza liczbę grup do 300 i ma wspólny budżet tworzenia grup. To zabezpieczenie zasobów pozostaje ograniczeniem przed otwartą premierą. Brak podziału na podstawie IP. Bez prowadzącego puste zaproszenie wygasa po 10 min. Po rozpoczęciu spotkania obowiązuje maksymalnie 4 h od utworzenia. Po zakończeniu przez minutę dostępny jest ostatni stan dla spóźnionych odbiorców.
- Na mapie publikowane są wyłącznie ręcznie wybrane pola 1° × 1°. Każdy może odczytać zbiór pól, bez liczników, nazw i kontaktu. Istnieje możliwość wnioskowania o obecności na słabo zaludnionym obszarze. Światło można zgasić, wygasa też po godzinie lub po zakończeniu. Słońce wyliczamy z czasu UTC według [NOAA](https://gml.noaa.gov/grad/solcalc/solareqns.PDF). Kontury lądów i Polski pochodzą z Natural Earth przez world-atlas. Licencje zachowano w plikach danych.
- Domowa biblioteka podstawowa zawiera pięć kolęd z Cantare, wybór dwóch zwrotek Adeste fideles i krótkie teksty dwóch pieśni adwentowych. Rozszerzenie pobiera bieżący publiczny pakiet Cantare. Przed publikacją zweryfikować teksty, ich warianty, tłumaczenia i zakres zgód na wydruk. Edytor składu obsługuje zestaw podstawowy.
- Każda wersja ma oddzielną pamięć aplikacji. Gotowość do śpiewu bez sieci zależy od pomyślnego pierwszego pobrania. Spotkania sieciowe, rozsyłanie aplikacji przez hotspot, wspólny odsłuch na jednym głośniku i bezpośrednia wymiana albumów to różne funkcje. Zaimplementowano pierwszą z nich. Nie ma płatności, automatycznej publikacji ani usług chmurowych dla wspomnień.

## Weryfikacja

`npm test` zawiera testy modułów i serwera. `tests/e2e/adeste.mjs` eksportuje `testAdeste(browser, origin)` dla Chromium z Playwright i symulowanym mikrofonem. Test używa testowego serwera. Odczytuje kod QR niezależnym dekoderem i podaje próbny sygnał trasy.

Przed pilotażem sprawdzić prawdziwe urządzenia (iPhone oraz starszy Android), rzeczywistą synchronizację w tłumie, utratę sieci w trakcie, odrębną zgodę na nagrywanie, zużycie baterii, aktualizacje i obciążenie CDN. Kontrola wdrożeniowa Cantare nie zastępuje testu nowego modułu.

Z zainstalowanymi testowo Playwright i Chromium można wykonać `node tests/e2e/adeste.mjs`. Uruchomi osobny serwer na wolnym porcie, z tymczasowym katalogiem danych. Zmienne `NODE_PATH` oraz `CHROMIUM_PATH` pozwalają wskazać moduły i przeglądarkę spoza repozytorium.

Do pokazania bez sieci służą [cztery slajdy z ekranami](adeste/Adeste-pokaz.pdf) oraz [przykładowy śpiewnik](adeste/Adeste-spiewnik.pdf).
