// Cantare — domyślny słownik etykiet interfejsu (PL). Administrator może nadpisać każdą z nich w /admin.
// Uwaga: w interfejsie zawsze „kolędowanie”.

export const DEFAULT_LABELS = {
  'brand.name': 'Cantare',
  'brand.sub': 'śpiewniki na żywo',

  'gate.locked.title': 'Wstęp przez link zaproszenia',
  'gate.locked.hint': 'Poproś kogoś z grupy, żeby pokazał Ci swój kod QR „Podziel się”, i zeskanuj go aparatem telefonu.',
  'gate.locked.ios': 'Masz już Cantare w Safari? Otwórz je tam, stuknij Udostępnij i wybierz „Do ekranu początkowego” jeszcze raz.',
  'gate.name.title': 'Wejdź do śpiewnika',
  'gate.name.hint': 'Podaj swoje imię albo wejdź anonimowo.',
  'gate.name.hintFrom': 'Zaproszenie od: {name}. Podaj swoje imię lub wejdź anonimowo.',
  'gate.name.placeholder': 'Twoje imię (np. Ania)',
  'gate.name.aria': 'Twoje imię',
  'gate.name.submit': 'Wejdź do Cantare',
  'gate.name.anon': 'Wejdź anonimowo',
  'gate.name.missing': 'Wpisz imię lub wybierz „Wejdź anonimowo”',
  'gate.handoff.title': 'Przejmij prowadzenie',
  'gate.handoff.hint': 'Podaj swoje imię albo wejdź anonimowo, a poprowadzisz kolędowanie.',
  'gate.wait.title': 'Łączę…',
  'gate.wait.invite': 'Sprawdzam link zaproszenia…',
  'gate.wait.access': 'Sprawdzam dostęp…',
  'gate.wait.handoff': 'Przejmuję prowadzenie…',
  'move.open': 'Przenieś moją aplikację na inne urządzenie',
  'move.title': 'Przenieś aplikację',
  'move.hint': 'Zeskanuj ten kod drugim telefonem albo otwórz na nim link. Tam pojawi się Twoje konto, a tu aplikacja się wyloguje.',
  'move.copy': 'Kopiuj link',
  'move.share': 'Udostępnij',
  'move.copied': 'Skopiowano link przeniesienia.',
  'move.note': 'Kod działa 10 minut i tylko raz. Każde otwarcie tego okna tworzy nowy kod.',
  'move.offline': 'Brak połączenia. Spróbuj za chwilę.',
  'moved.title': 'Aplikacja przeniesiona na inne urządzenie',
  'moved.hint': 'Aby śpiewać znowu na tym telefonie, zeskanuj kod QR zaproszenia od kogoś ze środka.',
  'moved.wait': 'Przenoszę aplikację na to urządzenie…',
  'moved.invalid': 'Ten kod przeniesienia wygasł albo został już użyty. Otwórz go ponownie na poprzednim urządzeniu.',
  'gate.error.title': 'Nie udało się wejść',
  'gate.error.default': 'Link zaproszenia jest nieprawidłowy.',
  'gate.error.back': 'Wróć',
  'gate.badge': '✦ Zaproszenie',
  'gate.desktopQr': 'Zeskanuj telefonem, aby otworzyć Cantare mobilnie',
  'gate.adminLink': 'Panel administratora (drzewko)',

  'wait.title': 'Kolędowanie',
  'wait.connecting': 'Łączę z kolędowaniem…',
  'wait.soon': 'Zaraz zaczynamy',
  'wait.startsAt': 'Zaczynamy o {time}',
  'wait.startsOn': 'Zaczynamy {date} o {time}',
  'wait.ended': 'Kolędowanie zakończone. Dziękujemy za wspólny śpiew!',
  'wait.hint': 'Nic nie musisz robić. Gdy prowadzący zacznie, tekst pojawi się sam.',
  'wait.in': 'za {t}',
  'wait.qr.title': 'Zaproś kolejną osobę',
  'wait.qr.hint': 'Pokaż ten kod QR. Po zeskanowaniu wystarczy podać imię.',
  'wait.qr.aria': 'Twój kod QR zaproszenia',
  'wait.install': '↓ Zainstaluj aplikację na telefonie',
  'install.ios.a': 'Aby zainstalować, stuknij',
  'install.ios.b': 'w Safari, potem „Do ekranu początkowego”. Aplikacja otworzy się z Twoim kontem.',
  'install.claiming': 'Otwieram Twoje konto w zainstalowanej aplikacji…',
  'install.claimFailed': 'Nie udało się otworzyć tu Twojego konta. Podaj imię, aby wejść.',
  'wait.note': 'Ekrany wszystkich kolędników świecą w jednym rytmie.',

  'footer.installed': 'zainstalowano',
  'footer.version': 'wersja',
  'footer.synced': 'zsynchronizowano',
  'footer.aria': 'Status wersji i synchronizacji',
  'age.now': 'teraz',
  'age.moment': 'przed chwilą',

  'stage.verse': 'Zwrotka {n} / {total}',
  'stage.breath': 'weź oddech',
  'stage.countdown': 'Weź oddech · zaczynamy razem',
  'stage.sync.ok': 'Zsynchronizowano z prowadzącym',
  'stage.sync.count': 'Zsynchronizowano · {n} os.',
  'stage.sync.reconnect': 'Ponowne łączenie…',
  'stage.sync.noLeader': 'Prowadzący chwilowo rozłączony…',
  'stage.invite.aria': 'Zaproś osobę do aplikacji',
  'stage.audio.aria': 'Przełącz podkład muzyczny',
  'stage.audio.on': 'Podkład muzyczny włączony',
  'stage.audio.off': 'Podkład wyciszony',
  'stage.kamerton.toast': '♪ Ton początkowy: {key}',

  'share.open': 'Podziel się',
  'share.title': 'Podziel się',
  'share.copy': 'Kopiuj link',
  'share.share': 'Udostępnij',
  'share.copied': 'Skopiowano link zaproszenia.',

  'conductor.role': 'Prowadzący kolędowanie',
  'conductor.mode.aria': 'Tryb prowadzenia',
  'conductor.mode.auto': 'Z rytmem',
  'conductor.mode.tap': 'Dyrygent',
  'conductor.verses.aria': 'Zwrotki',
  'conductor.kamerton': '♪ Ton',
  'conductor.kamerton.title': 'Zagraj dźwięk startowy wszystkim',
  'conductor.restart.aria': 'Od początku',
  'conductor.play.aria': 'Odtwórz lub wstrzymaj',
  'conductor.tempo.aria': 'Tempo',
  'conductor.tempo.slower': 'Wolniej',
  'conductor.tempo.faster': 'Szybciej',
  'conductor.prev.aria': 'Poprzedni wers',
  'conductor.next': 'Następny wers',
  'conductor.next.hint': 'Stuknij w rytmie śpiewu',
  'conductor.notLeader': 'Tylko prowadzący może sterować śpiewnikiem.',

  'handoff.give': '⇄ Przekaż',
  'handoff.give.title': 'Przekaż prowadzenie',
  'handoff.modal.title': 'Przekaż prowadzenie',
  'handoff.modal.hint': 'Niech druga osoba zeskanuje ten kod. Poprowadzi to samo kolędowanie, a Ty możesz odebrać prowadzenie w każdej chwili.',
  'handoff.modal.expires': 'Kod ważny jeszcze {s} s',
  'handoff.modal.expired': 'Kod wygasł. Zamknij i spróbuj ponownie.',
  'handoff.qr.aria': 'Kod QR przekazania prowadzenia',
  'handoff.reclaim': 'Odbierz prowadzenie',
  'handoff.lent': 'Prowadzi teraz inna osoba',
  'handoff.gotIt': 'Prowadzisz kolędowanie',
  'handoff.takenBack': 'Prowadzenie wróciło do właściciela',
  'handoff.reclaimed': 'Prowadzenie odebrane',
  'handoff.borrowed': 'Prowadzenie przekazane',
  'handoff.invalid': 'Ten kod przekazania jest nieważny albo już wykorzystany.',
  'takeover.stale': 'Prowadzi teraz inne urządzenie.',

  'songbook.title': 'Śpiewnik kolęd',
  'songbook.search': 'Szukaj w tytułach i tekstach…',
  'songbook.more': 'Pokazano {n} z {total}. Dopisz słowo, aby zawęzić.',
  'songbook.empty': 'Nie znaleziono kolędy.',
  'songbook.chords': 'Pokaż chwyty gitarowe',
  'songbook.audioAll': 'Podkład muzyczny na telefonach wszystkich kolędników',
  'songbook.textOnly': 'tekst',
  'common.close': 'Zamknij',
  'plural.verse.one': 'zwrotka',
  'plural.verse.few': 'zwrotki',
  'plural.verse.many': 'zwrotek',

  'invite.title': 'Udostępnij zaproszenie',
  'invite.stats': 'Twój węzeł: {name} ({id}) · Wpuszczono: {n} os. (Link: {link} · QR: {qr})',
  'invite.link.title': 'Utwórz link z opisem',
  'invite.link.tag': 'Bez limitu',
  'invite.link.desc': 'Nadaj linkowi własną nazwę lub krótki opis (np. „Rodzina”, „Ania”, „Orszak”). Każdy, kto otrzyma link, wejdzie podając imię lub anonimowo.',
  'invite.link.placeholder': 'Opis linku (np. Rodzina, Chór…)',
  'invite.link.aria': 'Opis linku zaproszenia',
  'invite.link.add': '+ Link',
  'invite.link.none': 'Nie masz jeszcze utworzonych linków. Wpisz opis powyżej i wybierz „+ Link”.',
  'invite.link.default': 'Zaproszenie',
  'invite.link.copy': 'Kopiuj link',
  'invite.link.copied': 'Skopiowano link „{label}”!',
  'invite.link.send': 'Wyślij…',
  'invite.link.delete': 'Usuń link',
  'invite.link.shareText': 'Dołącz do Cantare ({label}):',
  'invite.uses.one': 'wejście',
  'invite.uses.few': 'wejścia',
  'invite.uses.many': 'wejść',
  'invite.qr.title': 'Twój stały kod QR',
  'invite.qr.tag': 'Zawsze aktywny',
  'invite.qr.desc': 'Zeskanowanie kodu otwiera ekran wejścia pod Twoim węzłem w drzewku.',
  'invite.joined.link': '✦ {name} dołączył(a) przez link!',
  'invite.joined.qr': '✦ {name} dołączył(a) przez QR!',
  'invite.joined.label': '✦ {name} dołączył(a) przez „{label}”!',
  'invite.welcome': 'Witaj w Cantare, {name}!',

  'orszak.red': 'Orszak Czerwony',
  'orszak.green': 'Orszak Zielony',
  'orszak.blue': 'Orszak Niebieski',
  'orszak.sub': 'Test synchronizacji · pokaż ekran do sceny',

  'boot.wait': 'Pobieram śpiewnik…',
  'boot.sub': 'Nic nie musisz robić. Słaby zasięg — próbuję ponownie sam.',
  'join.pending': 'Dużo osób dołącza — zapisujemy Cię automatycznie, możesz już śpiewać',
  'admin.holder.none': 'Nikt nie prowadzi',
  'admin.tree.holder': 'prowadzi',
  'admin.preview.title': 'Podgląd — to widzą śpiewający',
  'admin.preview.idle': 'Nic nie jest teraz śpiewane',
  'admin.preview.playing': 'gra',
  'admin.preview.paused': 'pauza',
  'admin.preview.countdown': 'start za {s} s',
  'admin.preview.verse': 'Zwrotka {n} / {of}',
  'admin.takeover': 'Przejmij prowadzenie',
  'admin.takeover.confirm': 'Na pewno? Stuknij jeszcze raz',
  'admin.takeover.hint': 'To urządzenie zacznie prowadzić. Śpiew nie zostanie przerwany.',
  'admin.takeover.now': 'Teraz prowadzi: {name}',
  'admin.takeover.offline': 'Brak połączenia z serwerem.',
  'admin.assign': 'Ustaw jako prowadzącego',
  'admin.assign.done': 'Prowadzi teraz ta osoba.',
  'admin.assign.offline': 'Ten telefon nie jest teraz połączony.',
  'admin.phone': 'Przejdź na telefon',
  'admin.phone.title': 'Otwórz panel na telefonie',
  'admin.phone.hint': 'Zeskanuj aparatem telefonu. Kod działa 10 minut i tylko raz.',
  'admin.phone.left': 'Kod ważny jeszcze {m} min',
  'admin.phone.expired': 'Kod wygasł. Zamknij to okno i otwórz je ponownie.',
  'admin.phone.done': 'Telefon zalogowany',
  'admin.phone.invalid': 'Ten kod wygasł albo został już użyty. Otwórz go ponownie na komputerze albo wpisz PIN.',
  'admin.phone.offline': 'Brak połączenia. Otwórz kod ponownie na komputerze albo wpisz PIN.',
  'admin.reclaim.hint': '„Odbierz prowadzenie”: nikt nie będzie prowadził, dopóki nie ustawisz nowej osoby.',
  'admin.reclaim.done': 'Odebrano. Nikt nie prowadzi, dopóki ktoś nie użyje nowego kodu „Ustaw prowadzącego”.',

  'error.generic': 'Wystąpił błąd.',
};

let overrides = {};

export function setLabelOverrides(next) {
  overrides = next && typeof next === 'object' ? next : {};
}

export function t(key, vars) {
  let s = overrides[key];
  if (typeof s !== 'string' || !s) s = DEFAULT_LABELS[key];
  if (typeof s !== 'string') return key;
  if (vars) {
    s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  return s;
}

const ATTRS = [
  ['data-l-ph', 'placeholder'],
  ['data-l-aria', 'aria-label'],
  ['data-l-title', 'title'],
];

export function applyLabels(root = document) {
  root.querySelectorAll('[data-l]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-l'));
  });
  for (const [src, dst] of ATTRS) {
    root.querySelectorAll(`[${src}]`).forEach((el) => {
      el.setAttribute(dst, t(el.getAttribute(src)));
    });
  }
}
